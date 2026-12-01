import { describe, expect, it } from "vitest";
import { CivitaiClient, isAllowedHost, parseRetryAfter } from "../src/civitai/client.js";
import { ApiError } from "../src/errors.js";
import { clientOptions, fakeClock, fakeFetch, jsonResponse, recordingLogger } from "./helpers.js";

function setup(handler: Parameters<typeof fakeFetch>[0], overrides: Parameters<typeof clientOptions>[0] = {}) {
  const clock = fakeClock();
  const logger = recordingLogger();
  const { fetch, calls } = fakeFetch(handler);
  const client = new CivitaiClient(clientOptions(overrides), {
    fetch,
    sleep: clock.sleep,
    now: clock.now,
    logger,
  });
  return { client, calls, clock, logger };
}

async function rejection(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) {
      return error;
    }
    throw error;
  }
  throw new Error("拒否されませんでした");
}

describe("CivitaiClient.getJson", () => {
  // CWF-DD-001 TR-06
  it("同時に2本以上通信せず、前の通信の終了からリクエスト間隔を空ける", async () => {
    const clock = fakeClock();
    let inFlight = 0;
    let maxInFlight = 0;
    const starts: number[] = [];
    const ends: number[] = [];
    const { fetch } = fakeFetch(async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      starts.push(clock.now());
      await Promise.resolve();
      clock.advance(100);
      ends.push(clock.now());
      inFlight -= 1;
      return jsonResponse({ items: [] });
    });
    const client = new CivitaiClient(clientOptions({ requestIntervalMs: 1_000 }), {
      fetch,
      sleep: clock.sleep,
      now: clock.now,
      logger: recordingLogger(),
    });

    await Promise.all([
      client.getJson("IF-103", "/api/v1/model-versions/1", {}, "r1"),
      client.getJson("IF-103", "/api/v1/model-versions/2", {}, "r2"),
      client.getJson("IF-103", "/api/v1/model-versions/3", {}, "r3"),
    ]);

    expect(maxInFlight).toBe(1);
    expect(starts).toHaveLength(3);
    for (let i = 1; i < starts.length; i += 1) {
      expect((starts[i] ?? 0) - (ends[i - 1] ?? 0)).toBeGreaterThanOrEqual(1_000);
    }
  });

  // CWF-DD-001 TR-07、CWF-IF-001 TR-IF-05
  it("503 と Retry-After に対し、指定秒数以上待って同じ条件で再送する", async () => {
    const { client, calls, clock } = setup((_call, index) =>
      index === 0 ? jsonResponse({}, 503, { "retry-after": "5" }) : jsonResponse({ ok: true }),
    );

    await expect(client.getJson("IF-101", "/api/v1/models", { query: "x" }, "r1")).resolves.toEqual({ ok: true });

    expect(calls).toHaveLength(2);
    expect(calls[1]?.url).toBe(calls[0]?.url);
    expect(clock.sleeps[0]).toBeGreaterThanOrEqual(5_000);
  });

  it("429・503 が上限を超えて続いたら UPSTREAM_RATE_LIMITED を返す", async () => {
    const { client, calls } = setup(() => jsonResponse({}, 429, { "retry-after": "3" }), { maxRetries: 3 });

    const error = await rejection(client.getJson("IF-101", "/api/v1/models", {}, "r1"));

    expect(error.code).toBe("UPSTREAM_RATE_LIMITED");
    expect(error.retryAfterSec).toBe(3);
    expect(calls).toHaveLength(4);
  });

  it("Retry-After が 120 秒を超えたら再試行しない", async () => {
    const { client, calls } = setup(() => jsonResponse({}, 503, { "retry-after": "121" }));

    const error = await rejection(client.getJson("IF-101", "/api/v1/models", {}, "r1"));

    expect(error.code).toBe("UPSTREAM_RATE_LIMITED");
    expect(error.retryAfterSec).toBe(121);
    expect(calls).toHaveLength(1);
  });

  it("その他の 5xx は 2・4・8 秒待って再試行し、上限を超えたら再試行可能な UPSTREAM_ERROR にする", async () => {
    const { client, calls, clock } = setup(() => jsonResponse({}, 500));

    const error = await rejection(client.getJson("IF-103", "/api/v1/model-versions/1", {}, "r1"));

    expect(error.code).toBe("UPSTREAM_ERROR");
    expect(error.retryable).toBe(true);
    expect(calls).toHaveLength(4);
    expect(clock.sleeps).toEqual([2_000, 4_000, 8_000]);
  });

  it("404 は再試行せず NOT_FOUND、その他の 4xx は再試行しない UPSTREAM_ERROR にする", async () => {
    const notFound = setup(() => jsonResponse({}, 404));
    expect((await rejection(notFound.client.getJson("IF-103", "/x", {}, "r1"))).code).toBe("NOT_FOUND");
    expect(notFound.calls).toHaveLength(1);

    const forbidden = setup(() => jsonResponse({}, 403));
    const error = await rejection(forbidden.client.getJson("IF-103", "/x", {}, "r1"));
    expect(error.code).toBe("UPSTREAM_ERROR");
    expect(error.retryable).toBe(false);
    expect(forbidden.calls).toHaveLength(1);
  });

  it("タイムアウトと接続失敗を再試行し、上限を超えたら UPSTREAM_TIMEOUT・UPSTREAM_ERROR にする", async () => {
    const timeout = setup(
      () => {
        throw Object.assign(new Error("timeout"), { name: "TimeoutError" });
      },
      { maxRetries: 1 },
    );
    expect((await rejection(timeout.client.getJson("IF-103", "/x", {}, "r1"))).code).toBe("UPSTREAM_TIMEOUT");
    expect(timeout.calls).toHaveLength(2);

    const network = setup(
      () => {
        throw new TypeError("fetch failed");
      },
      { maxRetries: 0 },
    );
    const error = await rejection(network.client.getJson("IF-103", "/x", {}, "r1"));
    expect(error.code).toBe("UPSTREAM_ERROR");
    expect(error.retryable).toBe(true);
  });

  it("JSON として読めない応答は UPSTREAM_ERROR にする", async () => {
    const { client } = setup(() => new Response("<html>", { status: 200 }));
    expect((await rejection(client.getJson("IF-103", "/x", {}, "r1"))).code).toBe("UPSTREAM_ERROR");
  });

  // CWF-DD-001 TR-08
  it("IF-101 は既定で nsfw（browsingLevel なし）、IF-102 は browsingLevel（nsfw なし）を付け、指定時は上書きできる", async () => {
    const { client, calls } = setup(() => jsonResponse({ items: [] }));

    await client.getJson(
      "IF-101",
      "/api/v1/models",
      { types: "Workflows", browsingLevel: "31", nsfw: "invalid" },
      "r1",
    );
    await client.getJson("IF-101", "/api/v1/models", { types: "Workflows", nsfw: "true" }, "r1b");
    await client.getJson("IF-102", "/api/v1/images", { withMeta: "true", nsfw: "true" }, "r2");
    await client.getJson("IF-102", "/api/v1/images", { withMeta: "true", browsingLevel: 31 }, "r2b");
    await client.getJson("IF-103", "/api/v1/model-versions/1", {}, "r3");

    const modelDefault = new URL(calls[0]?.url ?? "").searchParams;
    expect(modelDefault.has("browsingLevel")).toBe(false);
    expect(modelDefault.getAll("nsfw")).toEqual(["false"]);

    const modelExplicit = new URL(calls[1]?.url ?? "").searchParams;
    expect(modelExplicit.getAll("nsfw")).toEqual(["true"]);

    const imageDefault = new URL(calls[2]?.url ?? "").searchParams;
    expect(imageDefault.getAll("browsingLevel")).toEqual(["1"]);
    expect(imageDefault.has("nsfw")).toBe(false);

    const imageExplicit = new URL(calls[3]?.url ?? "").searchParams;
    expect(imageExplicit.getAll("browsingLevel")).toEqual(["31"]);

    const versionParams = new URL(calls[4]?.url ?? "").searchParams;
    expect(versionParams.has("browsingLevel")).toBe(false);
    expect(versionParams.has("nsfw")).toBe(false);

    const permissive = setup(() => jsonResponse({ items: [] }), { browsingLevel: 3 });
    await permissive.client.getJson("IF-101", "/api/v1/models", { types: "Workflows" }, "r4");
    await permissive.client.getJson("IF-102", "/api/v1/images", { withMeta: "true" }, "r5");

    expect(new URL(permissive.calls[0]?.url ?? "").searchParams.get("nsfw")).toBe("true");
    expect(new URL(permissive.calls[1]?.url ?? "").searchParams.get("browsingLevel")).toBe("3");
  });

  it("配列のパラメータは同じ名前で複数送り、undefined は送らない", async () => {
    const { client, calls } = setup(() => jsonResponse({ items: [] }));

    await client.getJson("IF-101", "/api/v1/models", { baseModels: ["SDXL 1.0", "Pony"], tag: undefined, limit: 50 }, "r1");

    const params = new URL(calls[0]?.url ?? "").searchParams;
    expect(params.getAll("baseModels")).toEqual(["SDXL 1.0", "Pony"]);
    expect(params.has("tag")).toBe(false);
    expect(params.get("limit")).toBe("50");
  });

  // CWF-DD-001 TR-09
  it("トークンを Authorization ヘッダーでだけ送り、ログに出さない", async () => {
    const token = "secret-token-value-123";
    const { client, calls, logger } = setup(() => jsonResponse({ items: [] }), { token });

    await client.getJson("IF-101", "/api/v1/models", {}, "r1");

    expect(calls[0]?.headers.Authorization).toBe(`Bearer ${token}`);
    expect(calls[0]?.url).not.toContain(token);
    expect(JSON.stringify(logger.entries)).not.toContain(token);
    expect(logger.entries[0]).toMatchObject({ type: "civitai", requestId: "r1", ifId: "IF-101", status: 200 });
  });

  it("トークンがなければ Authorization ヘッダーを付けない", async () => {
    const { client, calls } = setup(() => jsonResponse({ items: [] }));
    await client.getJson("IF-101", "/api/v1/models", {}, "r1");
    expect(calls[0]?.headers.Authorization).toBeUndefined();
  });
});

describe("CivitaiClient.getBytes", () => {
  const options = { downloadHosts: ["civitai.com", ".cdn.example"], token: "secret-token-value-123" };

  // CWF-DD-001 TR-10
  it("HTTPS でない URL と、許可リスト外のホストは取得しない", async () => {
    const { client, calls } = setup(() => new Response(new Uint8Array([1])), options);

    expect((await rejection(client.getBytes("http://civitai.com/a.zip", 100, "r1"))).code).toBe("UPSTREAM_ERROR");
    expect((await rejection(client.getBytes("https://evil.example/a.zip", 100, "r1"))).code).toBe("UPSTREAM_ERROR");
    expect(calls).toHaveLength(0);
  });

  it("許可リスト外のホストへのリダイレクトを辿らない", async () => {
    const { client, calls } = setup(
      () => new Response(null, { status: 302, headers: { location: "https://evil.example/a.zip" } }),
      options,
    );

    expect((await rejection(client.getBytes("https://civitai.com/api/download/models/1", 100, "r1"))).code).toBe(
      "UPSTREAM_ERROR",
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.redirect).toBe("manual");
  });

  it("許可リストのホストへのリダイレクトは辿り、別のホストにはトークンを送らない", async () => {
    const { client, calls } = setup(
      (_call, index) =>
        index === 0
          ? new Response(null, { status: 302, headers: { location: "https://files.cdn.example/a.zip" } })
          : new Response(new Uint8Array([1, 2, 3])),
      options,
    );

    const bytes = await client.getBytes("https://civitai.com/api/download/models/1", 100, "r1");

    expect([...bytes]).toEqual([1, 2, 3]);
    expect(calls.map((call) => call.url)).toEqual([
      "https://civitai.com/api/download/models/1",
      "https://files.cdn.example/a.zip",
    ]);
    expect(calls[0]?.headers.Authorization).toBe("Bearer secret-token-value-123");
    expect(calls[1]?.headers.Authorization).toBeUndefined();
  });

  it("リダイレクトが上限を超えたら失敗する", async () => {
    const { client, calls } = setup(
      (_call, index) =>
        new Response(null, { status: 302, headers: { location: `https://civitai.com/hop/${index + 1}` } }),
      options,
    );

    expect((await rejection(client.getBytes("https://civitai.com/hop/0", 100, "r1"))).code).toBe("UPSTREAM_ERROR");
    expect(calls).toHaveLength(6);
  });

  // CWF-DD-001 TR-11
  it("申告サイズが上限を超えたら読まずに ARCHIVE_TOO_LARGE にする", async () => {
    const { client } = setup(
      () => new Response(new Uint8Array(10), { headers: { "content-length": "1000" } }),
      options,
    );
    expect((await rejection(client.getBytes("https://civitai.com/a.zip", 100, "r1"))).code).toBe("ARCHIVE_TOO_LARGE");
  });

  it("実測サイズが上限を超えた時点で ARCHIVE_TOO_LARGE にする", async () => {
    const { client } = setup(() => new Response(new Uint8Array(101)), options);
    expect((await rejection(client.getBytes("https://civitai.com/a.zip", 100, "r1"))).code).toBe("ARCHIVE_TOO_LARGE");
  });
});

describe("parseRetryAfter と isAllowedHost", () => {
  it("秒数と HTTP 日付を解釈する", () => {
    const now = Date.parse("2026-12-01T00:00:00Z");
    expect(parseRetryAfter("7", now)).toBe(7);
    expect(parseRetryAfter("Tue, 01 Dec 2026 00:00:10 GMT", now)).toBe(10);
    expect(parseRetryAfter("soon", now)).toBeNull();
    expect(parseRetryAfter(null, now)).toBeNull();
  });

  it("前に . を付けた項目はそのドメインとサブドメインを許す", () => {
    expect(isAllowedHost("civitai.com", ["civitai.com"])).toBe(true);
    expect(isAllowedHost("x.civitai.com", ["civitai.com"])).toBe(false);
    expect(isAllowedHost("x.civitai.com", [".civitai.com"])).toBe(true);
    expect(isAllowedHost("civitai.com", [".civitai.com"])).toBe(true);
    expect(isAllowedHost("evilcivitai.com", [".civitai.com"])).toBe(false);
  });
});

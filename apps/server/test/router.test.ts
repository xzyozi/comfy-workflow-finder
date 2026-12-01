import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { type Server, createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../src/errors.js";
import { type ApiServices, createRequestHandler } from "../src/http/router.js";
import { recordingLogger } from "./helpers.js";

interface Calls {
  search: unknown[];
  images: unknown[];
  archive: unknown[];
}

let server: Server | null = null;
let baseUrl = "";
let workDir = "";
let staticDir = "";

function stubServices(calls: Calls, failure: unknown = null): ApiServices {
  return {
    async searchWorkflows(query) {
      calls.search.push(query);
      if (failure !== null) {
        throw failure;
      }
      return { items: [], nextCursor: null };
    },
    async collectImageWorkflows(query) {
      calls.images.push(query);
      return { counts: { fetched: 0, withMeta: 0, withComfy: 0, invalidComfy: 0 }, workflows: [], nextCursor: null };
    },
    async inspectArchive(target) {
      calls.archive.push(target);
      return { archiveSizeBytes: 0, entries: [], rejectedEntries: [], workflows: [], invalidJsonCount: 0 };
    },
  };
}

async function start(failure: unknown = null) {
  const calls: Calls = { search: [], images: [], archive: [] };
  const logger = recordingLogger();
  const handler = createRequestHandler({
    services: stubServices(calls, failure),
    version: "0.1.0",
    syncMode: "local",
    staticDir,
    logger,
  });
  const created = createServer(handler);
  await new Promise<void>((resolve) => created.listen(0, "127.0.0.1", resolve));
  const address = created.address();
  if (typeof address !== "object" || address === null) {
    throw new Error("待ち受けアドレスを取得できません");
  }
  server = created;
  baseUrl = `http://127.0.0.1:${address.port}`;
  return { calls, logger };
}

async function errorCodeOf(response: Response): Promise<string> {
  const body = (await response.json()) as { error: { code: string } };
  return body.error.code;
}

beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), "cwf-router-"));
  staticDir = path.join(workDir, "dist");
  await mkdir(path.join(staticDir, "assets"), { recursive: true });
  await writeFile(path.join(staticDir, "index.html"), "<!doctype html><title>cwf</title>");
  await writeFile(path.join(staticDir, "assets", "app.js"), "console.log('app');");
  await writeFile(path.join(workDir, "secret.txt"), "must not be served");
});

afterEach(async () => {
  const current = server;
  server = null;
  if (current !== null) {
    await new Promise<void>((resolve) => current.close(() => resolve()));
  }
  await rm(workDir, { recursive: true, force: true });
});

describe("API", () => {
  it("稼働確認に応答し、リクエスト ID を返し、CORS のヘッダーを返さない", async () => {
    await start();
    const response = await fetch(`${baseUrl}/api/v1/health`, { headers: { Origin: "https://evil.example" } });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok", version: "0.1.0", syncMode: "local" });
    expect(response.headers.get("x-request-id")).toMatch(/.+/);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });

  // CWF-IF-001 TR-IF-09
  it("GET 以外のメソッドに 405 を返す", async () => {
    const { calls } = await start();
    const response = await fetch(`${baseUrl}/api/v1/workflows`, { method: "POST" });

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET");
    expect(await errorCodeOf(response)).toBe("METHOD_NOT_ALLOWED");
    expect(calls.search).toEqual([]);
  });

  // CWF-IF-001 TR-IF-01
  it("page を指定すると INVALID_PARAMETER を返し、処理を呼ばない", async () => {
    const { calls } = await start();
    const response = await fetch(`${baseUrl}/api/v1/workflows?query=x&page=2`);

    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe("INVALID_PARAMETER");
    expect(calls.search).toEqual([]);
  });

  it("未定義・重複・範囲外のパラメータを INVALID_PARAMETER にする", async () => {
    await start();
    for (const query of [
      "unknown=1",
      "limit=0",
      "limit=101",
      "limit=abc",
      "query=a&query=b",
      "sort=Best",
      "nsfw=1",
      `query=${"a".repeat(201)}`,
    ]) {
      const response = await fetch(`${baseUrl}/api/v1/workflows?${query}`);
      expect(response.status, query).toBe(400);
      expect(await errorCodeOf(response), query).toBe("INVALID_PARAMETER");
    }
  });

  it("検証したクエリで検索の処理を呼ぶ", async () => {
    const { calls } = await start();
    const response = await fetch(
      `${baseUrl}/api/v1/workflows?query=upscale&baseModels=SDXL%201.0&baseModels=Pony&sort=Newest&nsfw=true&cursor=abc`,
    );

    expect(response.status).toBe(200);
    expect(calls.search).toEqual([
      {
        query: "upscale",
        baseModels: ["SDXL 1.0", "Pony"],
        sort: "Newest",
        period: undefined,
        tag: undefined,
        username: undefined,
        nsfw: true,
        cursor: "abc",
        limit: 100,
      },
    ]);
  });

  it("画像の抽出は、絞り込み条件がちょうど1つのときだけ受け付ける", async () => {
    const { calls } = await start();

    for (const query of ["", "modelId=1&modelVersionId=2", "modelId=0", "limit=201&modelId=1", "modelId=1&nsfw=yes"]) {
      const response = await fetch(`${baseUrl}/api/v1/image-workflows?${query}`);
      expect(response.status, query).toBe(400);
    }
    const ok = await fetch(`${baseUrl}/api/v1/image-workflows?modelVersionId=7&nsfw=false&limit=200`);

    expect(ok.status).toBe(200);
    expect(calls.images).toEqual([
      { modelId: undefined, modelVersionId: 7, baseModels: undefined, nsfw: false, cursor: undefined, limit: 200 },
    ]);
  });

  it("zip の確認は、パスの ID を検証してから処理を呼ぶ", async () => {
    const { calls } = await start();

    for (const target of ["abc/1", "0/1", "1/2?x=1"]) {
      const response = await fetch(`${baseUrl}/api/v1/archives/${target}`);
      expect(response.status, target).toBe(400);
    }
    const ok = await fetch(`${baseUrl}/api/v1/archives/12/34`);

    expect(ok.status).toBe(200);
    expect(calls.archive).toEqual([{ modelVersionId: 12, fileId: 34 }]);
  });

  it("未定義のパスに NOT_FOUND を返す", async () => {
    await start();
    const response = await fetch(`${baseUrl}/api/v1/unknown`);
    expect(response.status).toBe(404);
    expect(await errorCodeOf(response)).toBe("NOT_FOUND");
  });

  it("流量制限のエラーは 503 と Retry-After で返す", async () => {
    await start(new ApiError("UPSTREAM_RATE_LIMITED", "Civitai の流量制限に達しました", { retryAfterSec: 30 }));
    const response = await fetch(`${baseUrl}/api/v1/workflows`);

    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("30");
    expect(await response.json()).toEqual({
      error: { code: "UPSTREAM_RATE_LIMITED", message: "Civitai の流量制限に達しました", retryable: true },
    });
  });

  it("想定外の例外は INTERNAL_ERROR にし、例外の内容を応答に含めない", async () => {
    const { logger } = await start(new Error("internal detail secret-value"));
    const response = await fetch(`${baseUrl}/api/v1/workflows`);
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(text).toContain("INTERNAL_ERROR");
    expect(text).not.toContain("secret-value");
    expect(JSON.stringify(logger.entries)).not.toContain("secret-value");
  });

  it("ログにクエリ文字列を記録しない", async () => {
    const { logger } = await start();
    await fetch(`${baseUrl}/api/v1/workflows?query=private-keyword`);

    expect(logger.entries).toContainEqual(
      expect.objectContaining({ type: "request", path: "/api/v1/workflows", status: 200 }),
    );
    expect(JSON.stringify(logger.entries)).not.toContain("private-keyword");
  });
});

describe("静的ファイル", () => {
  it("ビルド済み UI のファイルを返し、ないパスには index.html を返す", async () => {
    await start();

    const script = await fetch(`${baseUrl}/assets/app.js`);
    expect(script.status).toBe(200);
    expect(script.headers.get("content-type")).toBe("text/javascript; charset=utf-8");

    const route = await fetch(`${baseUrl}/library/item/1`);
    expect(route.status).toBe(200);
    expect(await route.text()).toContain("<title>cwf</title>");
  });

  it("フォルダの外を指すパスには応答しない", async () => {
    await start();
    for (const target of ["/..%2fsecret.txt", "/assets/..%2f..%2fsecret.txt", "/%2e%2e%2fsecret.txt"]) {
      const response = await fetch(`${baseUrl}${target}`);
      expect(response.status, target).toBe(404);
      expect(await response.text(), target).not.toContain("must not be served");
    }
  });

  it("GET・HEAD 以外のメソッドに 405 を返す", async () => {
    await start();
    const response = await fetch(`${baseUrl}/index.html`, { method: "DELETE" });
    expect(response.status).toBe(405);
  });
});

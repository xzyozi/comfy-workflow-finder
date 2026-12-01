import { describe, expect, it } from "vitest";
import { ApiClient, ApiClientError } from "../src/api/client.js";

function client(respond: (url: string) => Response | Promise<Response>) {
  const urls: string[] = [];
  const instance = new ApiClient({
    baseUrl: "http://127.0.0.1:8787/",
    fetch: async (input) => {
      urls.push(String(input));
      return respond(String(input));
    },
  });
  return { instance, urls };
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

async function rejection(promise: Promise<unknown>): Promise<ApiClientError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiClientError) {
      return error;
    }
    throw error;
  }
  throw new Error("拒否されませんでした");
}

describe("ApiClient", () => {
  it("クエリを組み立て、undefined の項目は送らない", async () => {
    const { instance, urls } = client(() => json({ items: [], nextCursor: null }));

    await instance.searchWorkflows({ query: "up scale", baseModels: ["SDXL 1.0", "Pony"], cursor: undefined, limit: 100 });
    await instance.imageWorkflows({ modelId: 5, limit: 50 });
    await instance.inspectArchive({ modelVersionId: 12, fileId: 34 });

    expect(urls).toEqual([
      "http://127.0.0.1:8787/api/v1/workflows?query=up+scale&baseModels=SDXL+1.0&baseModels=Pony&limit=100",
      "http://127.0.0.1:8787/api/v1/image-workflows?modelId=5&limit=50",
      "http://127.0.0.1:8787/api/v1/archives/12/34",
    ]);
  });

  it("エラー応答をコード・再試行可否・Retry-After 付きの ApiClientError にする", async () => {
    const { instance } = client(() =>
      json({ error: { code: "UPSTREAM_RATE_LIMITED", message: "流量制限", retryable: true } }, 503, {
        "retry-after": "30",
      }),
    );

    const error = await rejection(instance.health());

    expect(error).toMatchObject({ code: "UPSTREAM_RATE_LIMITED", message: "流量制限", retryable: true, status: 503, retryAfterSec: 30 });
  });

  it("接続できない場合は NETWORK_ERROR、解釈できない応答は INVALID_RESPONSE にする", async () => {
    const offline = new ApiClient({
      fetch: () => Promise.reject(new TypeError("Failed to fetch")),
    });
    expect((await rejection(offline.health())).code).toBe("NETWORK_ERROR");

    const { instance } = client(() => new Response("<html>", { status: 502 }));
    expect((await rejection(instance.health())).code).toBe("INVALID_RESPONSE");

    const array = client(() => json([]));
    expect((await rejection(array.instance.health())).code).toBe("INVALID_RESPONSE");
  });

  it("中断した場合は、中断のエラーをそのまま投げる", async () => {
    const controller = new AbortController();
    controller.abort();
    const aborted = new ApiClient({
      fetch: () => Promise.reject(new DOMException("aborted", "AbortError")),
    });

    await expect(aborted.health(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});

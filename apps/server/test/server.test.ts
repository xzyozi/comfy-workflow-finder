import type { Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { startAppServer } from "../src/server.js";
import { fakeClock, fakeFetch, jsonResponse, recordingLogger } from "./helpers.js";

let server: Server | null = null;

afterEach(async () => {
  const current = server;
  server = null;
  if (current !== null) {
    await new Promise<void>((resolve) => current.close(() => resolve()));
  }
});

function portOf(target: Server): number {
  const address = target.address();
  if (typeof address !== "object" || address === null) {
    throw new Error("待ち受けアドレスを取得できません");
  }
  return address.port;
}

describe("startAppServer", () => {
  // CWF-IF-001 TR-IF-10
  it("既定の設定では 127.0.0.1 だけで待ち受ける", async () => {
    server = await startAppServer(loadConfig({ PORT: "0" }, { staticDir: "/nonexistent" }), {
      logger: recordingLogger(),
    });

    const address = server.address();
    expect(typeof address === "object" && address !== null ? address.address : address).toBe("127.0.0.1");
  });

  // CWF-IF-001 TR-IF-03
  it("ブラウザからの検索を Civitai へ中継し、IF-101 には nsfw=false・types=Workflows/ComfyWorkflows、IF-102 には browsingLevel=1 を付ける", async () => {
    const clock = fakeClock();
    const { fetch: upstream, calls } = fakeFetch((call) =>
      call.url.includes("/api/v1/images")
        ? jsonResponse({ items: [], metadata: {} })
        : jsonResponse({ items: [{ id: 1, name: "wf" }], metadata: { nextCursor: "n2" } }),
    );
    server = await startAppServer(loadConfig({ PORT: "0" }, { staticDir: "/nonexistent" }), {
      fetch: upstream,
      sleep: clock.sleep,
      now: clock.now,
      logger: recordingLogger(),
      version: "9.9.9",
    });
    const base = `http://127.0.0.1:${portOf(server)}`;

    const search = await fetch(`${base}/api/v1/workflows?query=upscale&limit=10`);
    const images = await fetch(`${base}/api/v1/image-workflows?modelId=1`);
    const health = await fetch(`${base}/api/v1/health`);

    expect(search.status).toBe(200);
    expect(await search.json()).toMatchObject({ items: [{ civitaiModelId: 1, name: "wf" }], nextCursor: "n2" });
    expect(images.status).toBe(200);
    expect(await health.json()).toEqual({ status: "ok", version: "9.9.9", syncMode: "local" });

    expect(calls).toHaveLength(2);
    const searchParams = new URL(calls[0]?.url ?? "").searchParams;
    expect(new URL(calls[0]?.url ?? "").pathname).toBe("/api/v1/models");
    expect(searchParams.getAll("types")).toEqual(["Workflows", "ComfyWorkflows"]);
    expect(searchParams.has("browsingLevel")).toBe(false);
    expect(searchParams.get("nsfw")).toBe("false");
    expect(searchParams.get("query")).toBe("upscale");
    expect(searchParams.get("limit")).toBe("10");
    expect(searchParams.has("page")).toBe(false);
    const imageParams = new URL(calls[1]?.url ?? "").searchParams;
    expect(imageParams.get("browsingLevel")).toBe("1");
    expect(imageParams.get("withMeta")).toBe("true");
    expect(imageParams.get("modelId")).toBe("1");

    await fetch(`${base}/api/v1/workflows?query=upscale&nsfw=true`);
    await fetch(`${base}/api/v1/image-workflows?modelId=1&nsfw=true`);

    expect(new URL(calls[2]?.url ?? "").searchParams.get("nsfw")).toBe("true");
    expect(new URL(calls[3]?.url ?? "").searchParams.get("browsingLevel")).toBe("31");
  });
});

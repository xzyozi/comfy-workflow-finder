// E2E テスト用の起動スクリプト。模擬の Civitai と、ビルド済みの中継サーバー・UI を起動する。
// 実際の Civitai へは通信しない（CWF-ENV-001 QG-005）。
import { createServer } from "node:http";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MODEL_PAGES, NSFW_EXTRA_ITEM, imagesFor } from "./mock-data.mjs";

export const MOCK_PORT = 18788;
export const APP_PORT = 18787;

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../..");

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(payload);
}

const mock = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${MOCK_PORT}`);
  if (url.pathname === "/api/v1/models") {
    const cursor = url.searchParams.get("cursor") ?? "";
    const page = MODEL_PAGES[cursor];
    if (page === undefined) {
      sendJson(res, 400, { error: "unknown cursor" });
      return;
    }
    if (cursor === "page-3" && url.searchParams.get("nsfw") === "true") {
      sendJson(res, 200, { ...page, items: [...page.items, NSFW_EXTRA_ITEM] });
      return;
    }
    sendJson(res, 200, page);
    return;
  }
  if (url.pathname === "/api/v1/images") {
    sendJson(res, 200, imagesFor(Number(url.searchParams.get("modelVersionId") ?? "0")));
    return;
  }
  sendJson(res, 404, { error: "not found" });
});

await new Promise((resolve) => mock.listen(MOCK_PORT, "127.0.0.1", resolve));

const { loadConfig } = await import(pathToFileURL(path.join(repoRoot, "apps/server/dist/config.js")).href);
const { startAppServer } = await import(pathToFileURL(path.join(repoRoot, "apps/server/dist/server.js")).href);

const config = loadConfig(
  {
    HOST: "127.0.0.1",
    PORT: String(APP_PORT),
    CIVITAI_BASE_URL: `http://127.0.0.1:${MOCK_PORT}`,
    CIVITAI_REQUEST_INTERVAL_MS: "0",
    CIVITAI_MAX_RETRIES: "0",
  },
  { staticDir: path.join(repoRoot, "apps/web/dist") },
);
await startAppServer(config, { version: "e2e" });
process.stdout.write(`E2E server: http://127.0.0.1:${APP_PORT}\n`);

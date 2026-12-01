// 中継サーバーの起動。設定は環境変数から読む（CWF-ENV-001 §4.5）。
import { readFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { ConfigError, type ServerConfig, loadConfig } from "./config.js";
import { startAppServer, stdoutLogger } from "./server.js";

// dist/main.js から見た、ビルド済み UI（apps/web/dist）の位置。
const staticDir = fileURLToPath(new URL("../../web/dist/", import.meta.url));

function readVersion(): string {
  const packageJson: unknown = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  return typeof packageJson === "object" &&
    packageJson !== null &&
    "version" in packageJson &&
    typeof packageJson.version === "string"
    ? packageJson.version
    : "0.0.0";
}

let config: ServerConfig | null = null;
try {
  config = loadConfig(process.env, { staticDir });
} catch (error) {
  if (!(error instanceof ConfigError)) {
    throw error;
  }
  console.error(`[server] 設定が正しくありません: ${error.message}`);
  process.exitCode = 1;
}

if (config !== null) {
  const server = await startAppServer(config, { version: readVersion() });
  const address = server.address();
  stdoutLogger.log({
    type: "listening",
    address: typeof address === "object" && address !== null ? `${address.address}:${address.port}` : address,
    tokenConfigured: config.civitaiApiToken !== null,
  });
}

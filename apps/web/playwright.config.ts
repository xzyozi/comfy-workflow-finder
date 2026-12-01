// E2E テスト（CWF-ENV-001 QG-005）。Chromium で、ビルド済みの UI と中継サーバーを使う。
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:18787",
    acceptDownloads: true,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "node e2e/serve.mjs",
    url: "http://127.0.0.1:18787/api/v1/health",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});

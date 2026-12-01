import { readFileSync } from "node:fs";
import process from "node:process";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// CWF-DD-001 F-W06: v0.1 の同期方式は local だけ。ほかの値はビルドの失敗とする。
const syncMode = process.env.SYNC_MODE ?? "local";
if (syncMode !== "local") {
  throw new Error(`SYNC_MODE は v0.1 では local だけを受け付けます: ${syncMode}`);
}

const packageJson = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
  version: string;
};

export default defineConfig({
  plugins: [react()],
  define: {
    __SYNC_MODE__: JSON.stringify(syncMode),
    __APP_VERSION__: JSON.stringify(packageJson.version),
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
  },
});

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // libs/control-sync-ui のテストを拾わないよう、対象を明示する。
    include: ["packages/*/test/**/*.test.ts"],
    environment: "node",
  },
});

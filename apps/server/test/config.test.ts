import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.js";

const defaults = { staticDir: "/tmp/cwf-web-dist" };

describe("loadConfig", () => {
  it("環境変数がなければ既定値を使う（待ち受けは 127.0.0.1、browsingLevel は 1）", () => {
    const config = loadConfig({}, defaults);

    expect(config).toMatchObject({
      host: "127.0.0.1",
      port: 8787,
      civitaiApiToken: null,
      browsingLevel: 1,
      requestIntervalMs: 1_000,
      timeoutMs: 30_000,
      maxRetries: 3,
      downloadHosts: ["civitai.com", ".civitai.com", ".r2.cloudflarestorage.com"],
      archiveMaxBytes: 52_428_800,
      syncMode: "local",
      staticDir: "/tmp/cwf-web-dist",
    });
    expect(config.civitaiBaseUrl.href).toBe("https://civitai.com/");
  });

  it("環境変数の値を読み、空のトークンは未設定として扱う", () => {
    const config = loadConfig(
      {
        HOST: "0.0.0.0",
        PORT: "9000",
        CIVITAI_API_TOKEN: "  ",
        CIVITAI_BROWSING_LEVEL: "3",
        CIVITAI_DOWNLOAD_HOSTS: "civitai.com, .CDN.example",
      },
      defaults,
    );

    expect(config.host).toBe("0.0.0.0");
    expect(config.port).toBe(9000);
    expect(config.civitaiApiToken).toBeNull();
    expect(config.browsingLevel).toBe(3);
    expect(config.downloadHosts).toEqual(["civitai.com", ".cdn.example"]);
  });

  it("不正な値があれば ConfigError にする", () => {
    const invalidEnvs = [
      { PORT: "abc" },
      { PORT: "70000" },
      { CIVITAI_BROWSING_LEVEL: "0" },
      { CIVITAI_BASE_URL: "not a url" },
      { CIVITAI_BASE_URL: "ftp://civitai.com" },
      { CIVITAI_DOWNLOAD_HOSTS: "civitai.com/path" },
      { CIVITAI_DOWNLOAD_HOSTS: " , " },
      { SYNC_MODE: "relay" },
    ];
    for (const env of invalidEnvs) {
      expect(() => loadConfig(env, defaults), JSON.stringify(env)).toThrow(ConfigError);
    }
  });
});

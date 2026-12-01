// 中継サーバーの設定（CWF-ENV-001 §4.5）。起動時に検証し、不正な値があれば起動しない。

export interface ServerConfig {
  readonly host: string;
  readonly port: number;
  readonly civitaiApiToken: string | null;
  readonly civitaiBaseUrl: URL;
  readonly browsingLevel: number;
  readonly requestIntervalMs: number;
  readonly timeoutMs: number;
  readonly maxRetries: number;
  readonly downloadHosts: readonly string[];
  readonly archiveMaxBytes: number;
  readonly syncMode: "local";
  /** ビルド済み UI のフォルダ。 */
  readonly staticDir: string;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export type Env = Readonly<Record<string, string | undefined>>;

const HOST_PATTERN = /^\.?[a-z0-9-]+(\.[a-z0-9-]+)*$/;

function readText(env: Env, key: string, fallback: string): string {
  const value = env[key]?.trim();
  return value === undefined || value === "" ? fallback : value;
}

function readInteger(
  env: Env,
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = env[key]?.trim();
  if (raw === undefined || raw === "") {
    return fallback;
  }
  if (!/^[0-9]+$/.test(raw)) {
    throw new ConfigError(`${key} は整数で指定してください: ${raw}`);
  }
  const value = Number(raw);
  if (value < min || value > max) {
    throw new ConfigError(`${key} は ${min}〜${max} で指定してください: ${raw}`);
  }
  return value;
}

function readBaseUrl(env: Env): URL {
  const raw = readText(env, "CIVITAI_BASE_URL", "https://civitai.com");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError(`CIVITAI_BASE_URL が URL として正しくありません: ${raw}`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new ConfigError("CIVITAI_BASE_URL は http または https で指定してください");
  }
  return url;
}

function readDownloadHosts(env: Env): string[] {
  const hosts = readText(env, "CIVITAI_DOWNLOAD_HOSTS", "civitai.com,.civitai.com,.r2.cloudflarestorage.com")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter((host) => host !== "");
  if (hosts.length === 0) {
    throw new ConfigError("CIVITAI_DOWNLOAD_HOSTS を1つ以上指定してください");
  }
  for (const host of hosts) {
    if (!HOST_PATTERN.test(host)) {
      throw new ConfigError(`CIVITAI_DOWNLOAD_HOSTS のホスト名が正しくありません: ${host}`);
    }
  }
  return hosts;
}

export function loadConfig(env: Env, defaults: { staticDir: string }): ServerConfig {
  const syncMode = readText(env, "SYNC_MODE", "local");
  if (syncMode !== "local") {
    throw new ConfigError(`SYNC_MODE は v0.1 では local だけを受け付けます: ${syncMode}`);
  }
  const token = env.CIVITAI_API_TOKEN?.trim() ?? "";

  return {
    host: readText(env, "HOST", "127.0.0.1"),
    port: readInteger(env, "PORT", 8787, 0, 65_535),
    civitaiApiToken: token === "" ? null : token,
    civitaiBaseUrl: readBaseUrl(env),
    browsingLevel: readInteger(env, "CIVITAI_BROWSING_LEVEL", 1, 1, 31),
    requestIntervalMs: readInteger(env, "CIVITAI_REQUEST_INTERVAL_MS", 1_000, 0, 60_000),
    timeoutMs: readInteger(env, "CIVITAI_TIMEOUT_MS", 30_000, 1_000, 600_000),
    maxRetries: readInteger(env, "CIVITAI_MAX_RETRIES", 3, 0, 10),
    downloadHosts: readDownloadHosts(env),
    archiveMaxBytes: readInteger(env, "ARCHIVE_MAX_BYTES", 52_428_800, 1, 1_073_741_824),
    syncMode,
    staticDir: defaults.staticDir,
  };
}

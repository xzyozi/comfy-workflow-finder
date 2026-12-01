// Civitai への通信（CWF-DD-001 F-S02）。
// 通信を1本に直列化し、間隔・タイムアウト・再試行・browsingLevel・トークンを一括して扱う。
import { parseJsonOrUndefined } from "@cwf/shared";
import { ApiError } from "../errors.js";
import { MAX_REDIRECTS, RETRY_AFTER_MAX_SEC, RETRY_BACKOFF_MS } from "../limits.js";

export type CivitaiApiId = "IF-101" | "IF-102" | "IF-103";
export type CivitaiIfId = CivitaiApiId | "IF-104";

export type QueryValue = string | number | readonly string[] | undefined;
export type QueryParams = Readonly<Record<string, QueryValue>>;

export interface Logger {
  log(entry: Readonly<Record<string, unknown>>): void;
}

export interface CivitaiClientOptions {
  readonly baseUrl: URL;
  readonly token: string | null;
  readonly browsingLevel: number;
  readonly requestIntervalMs: number;
  readonly timeoutMs: number;
  readonly archiveTimeoutMs: number;
  readonly maxRetries: number;
  readonly downloadHosts: readonly string[];
}

export interface CivitaiClientDeps {
  readonly fetch: typeof fetch;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => number;
  readonly logger: Logger;
}

/** 1回の試行の結果。例外（ApiError）は再試行せずにそのまま失敗とする。 */
type AttemptOutcome<T> =
  | { readonly kind: "ok"; readonly status: number; readonly value: T }
  | { readonly kind: "status"; readonly status: number; readonly retryAfter: string | null }
  | { readonly kind: "timeout" }
  | { readonly kind: "network" };

type Decision = { readonly kind: "retry"; readonly delayMs: number } | { readonly kind: "fail"; readonly error: ApiError };

const USER_AGENT = "comfy-workflow-finder/0.1";

function isTimeoutError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  );
}

function backoffMs(attempt: number): number {
  const index = Math.min(attempt - 1, RETRY_BACKOFF_MS.length - 1);
  return RETRY_BACKOFF_MS[index] ?? 0;
}

/** `Retry-After` を秒に直す。秒数と HTTP 日付の両方を受け付け、解釈できなければ null。 */
export function parseRetryAfter(value: string | null, nowMs: number): number | null {
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  if (/^[0-9]+$/.test(trimmed)) {
    return Number(trimmed);
  }
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) {
    return null;
  }
  return Math.max(0, Math.ceil((date - nowMs) / 1000));
}

/** ホストが許可リストに含まれるか。前に `.` を付けた項目は、そのドメインとサブドメインを許す。 */
export function isAllowedHost(hostname: string, allowed: readonly string[]): boolean {
  const host = hostname.toLowerCase();
  return allowed.some((entry) => {
    if (entry.startsWith(".")) {
      return host === entry.slice(1) || host.endsWith(entry);
    }
    return host === entry;
  });
}

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

async function discardBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

function tooLarge(): ApiError {
  return new ApiError("ARCHIVE_TOO_LARGE", "配布ファイルが上限サイズを超えています");
}

async function readLimited(response: Response, maxBytes: number): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (reader === undefined) {
    return new Uint8Array(0);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (; ;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

export class CivitaiClient {
  readonly #options: CivitaiClientOptions;
  readonly #deps: CivitaiClientDeps;
  #queue: Promise<unknown> = Promise.resolve();
  #lastEndedAt: number | null = null;

  constructor(options: CivitaiClientOptions, deps: CivitaiClientDeps) {
    this.#options = options;
    this.#deps = deps;
  }

  /** IF-101〜IF-103 を呼び、JSON を返す。 */
  getJson(ifId: CivitaiApiId, path: string, params: QueryParams, requestId: string): Promise<unknown> {
    const url = new URL(path, this.#options.baseUrl);
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined) {
        continue;
      }
      if (typeof value === "string" || typeof value === "number") {
        url.searchParams.set(key, String(value));
      } else {
        for (const item of value) {
          url.searchParams.append(key, item);
        }
      }
    }
    // 省略時は設定値（CIVITAI_BROWSING_LEVEL）を既定値として使う。
    // /api/v1/models（IF-101）は browsingLevel を受け付けない（400 ZodError）ため nsfw で制御する。
    if (ifId === "IF-101") {
      url.searchParams.delete("browsingLevel");
      const nsfw = url.searchParams.get("nsfw");
      if (nsfw !== "true" && nsfw !== "false") {
        url.searchParams.set("nsfw", this.#options.browsingLevel <= 1 ? "false" : "true");
      }
    } else if (ifId === "IF-102") {
      url.searchParams.delete("nsfw");
      if (!url.searchParams.has("browsingLevel")) {
        url.searchParams.set("browsingLevel", String(this.#options.browsingLevel));
      }
    }

    return this.#schedule(() =>
      this.#withRetry<unknown>(ifId, requestId, this.#options.timeoutMs, async (signal) => {
        const response = await this.#deps.fetch(url, {
          headers: this.#headers(url, "application/json"),
          signal,
        });
        if (!response.ok) {
          await discardBody(response);
          return { kind: "status", status: response.status, retryAfter: response.headers.get("retry-after") };
        }
        const value = parseJsonOrUndefined(await response.text());
        if (value === undefined) {
          throw new ApiError("UPSTREAM_ERROR", "Civitai の応答を解釈できません", {
            upstreamStatus: response.status,
          });
        }
        return { kind: "ok", status: response.status, value };
      }),
    );
  }

  /**
   * 配布ファイル（IF-104）を取得する。HTTPS と許可リストのホストだけを受け付け、
   * リダイレクトは行き先ごとに同じ確認をして辿る。上限を超えたら読むのをやめる。
   */
  async getBytes(rawUrl: string, maxBytes: number, requestId: string): Promise<Uint8Array> {
    const initial = this.#checkDownloadUrl(rawUrl);
    return await this.#schedule(() =>
      this.#withRetry<Uint8Array>("IF-104", requestId, this.#options.archiveTimeoutMs, async (signal) => {
        let current = initial;
        for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
          const response = await this.#deps.fetch(current, {
            headers: this.#headers(current, "*/*"),
            signal,
            redirect: "manual",
          });
          if (isRedirect(response.status)) {
            await discardBody(response);
            const location = response.headers.get("location");
            if (location === null) {
              break;
            }
            current = this.#checkDownloadUrl(new URL(location, current).toString());
            continue;
          }
          if (!response.ok) {
            await discardBody(response);
            return { kind: "status", status: response.status, retryAfter: response.headers.get("retry-after") };
          }
          const declared = response.headers.get("content-length");
          if (declared !== null && /^[0-9]+$/.test(declared.trim()) && Number(declared) > maxBytes) {
            await discardBody(response);
            throw tooLarge();
          }
          return { kind: "ok", status: response.status, value: await readLimited(response, maxBytes) };
        }
        throw new ApiError("UPSTREAM_ERROR", "配布ファイルのリダイレクトを辿れません");
      }),
    );
  }

  #headers(url: URL, accept: string): Record<string, string> {
    const headers: Record<string, string> = { Accept: accept, "User-Agent": USER_AGENT };
    // トークンは Civitai API のホストにだけ送る。配布用の別ホストには送らない。
    if (this.#options.token !== null && url.host === this.#options.baseUrl.host) {
      headers.Authorization = `Bearer ${this.#options.token}`;
    }
    return headers;
  }

  #checkDownloadUrl(raw: string): URL {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new ApiError("UPSTREAM_ERROR", "配布ファイルの URL を解釈できません");
    }
    if (url.protocol !== "https:" || !isAllowedHost(url.hostname, this.#options.downloadHosts)) {
      throw new ApiError("UPSTREAM_ERROR", "許可されていない配布元のため取得しません");
    }
    return url;
  }

  /** 前の要求が終わってから次を始める（同時に1本だけ）。 */
  #schedule<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(task, task);
    this.#queue = run.catch(() => undefined);
    return run;
  }

  async #waitForInterval(): Promise<number> {
    if (this.#lastEndedAt === null) {
      return 0;
    }
    const waitMs = this.#lastEndedAt + this.#options.requestIntervalMs - this.#deps.now();
    if (waitMs <= 0) {
      return 0;
    }
    await this.#deps.sleep(waitMs);
    return waitMs;
  }

  async #withRetry<T>(
    ifId: CivitaiIfId,
    requestId: string,
    timeoutMs: number,
    attemptOnce: (signal: AbortSignal) => Promise<AttemptOutcome<T>>,
  ): Promise<T> {
    const maxAttempts = this.#options.maxRetries + 1;
    for (let attempt = 1; ; attempt += 1) {
      const waitMs = await this.#waitForInterval();
      const startedAt = this.#deps.now();
      let outcome: AttemptOutcome<T>;
      try {
        outcome = await attemptOnce(AbortSignal.timeout(timeoutMs));
      } catch (error) {
        if (error instanceof ApiError) {
          this.#finish(ifId, requestId, attempt, startedAt, waitMs, error.code, error.upstreamStatus);
          throw error;
        }
        outcome = isTimeoutError(error) ? { kind: "timeout" } : { kind: "network" };
      }
      const status = outcome.kind === "ok" || outcome.kind === "status" ? outcome.status : null;
      this.#finish(ifId, requestId, attempt, startedAt, waitMs, outcome.kind, status);

      if (outcome.kind === "ok") {
        return outcome.value;
      }
      const decision = this.#decide(outcome, attempt, maxAttempts);
      if (decision.kind === "fail") {
        throw decision.error;
      }
      await this.#deps.sleep(decision.delayMs);
    }
  }

  #finish(
    ifId: CivitaiIfId,
    requestId: string,
    attempt: number,
    startedAt: number,
    waitMs: number,
    outcome: string,
    status: number | null,
  ): void {
    const endedAt = this.#deps.now();
    this.#lastEndedAt = endedAt;
    // URL・ヘッダー・応答本文は記録しない（NFR-02）。
    this.#deps.logger.log({
      type: "civitai",
      requestId,
      ifId,
      attempt,
      outcome,
      status,
      durationMs: endedAt - startedAt,
      waitMs,
    });
  }

  #decide(outcome: Exclude<AttemptOutcome<unknown>, { kind: "ok" }>, attempt: number, maxAttempts: number): Decision {
    const canRetry = attempt < maxAttempts;
    if (outcome.kind === "timeout") {
      return canRetry
        ? { kind: "retry", delayMs: backoffMs(attempt) }
        : { kind: "fail", error: new ApiError("UPSTREAM_TIMEOUT", "Civitai からの応答がタイムアウトしました") };
    }
    if (outcome.kind === "network") {
      return canRetry
        ? { kind: "retry", delayMs: backoffMs(attempt) }
        : { kind: "fail", error: new ApiError("UPSTREAM_ERROR", "Civitai に接続できません", { retryable: true }) };
    }

    const { status } = outcome;
    if (status === 429 || status === 503) {
      const retryAfterSec = parseRetryAfter(outcome.retryAfter, this.#deps.now());
      const rateLimited = new ApiError("UPSTREAM_RATE_LIMITED", "Civitai の流量制限に達しました", {
        retryAfterSec,
        upstreamStatus: status,
      });
      if (!canRetry || (retryAfterSec !== null && retryAfterSec > RETRY_AFTER_MAX_SEC)) {
        return { kind: "fail", error: rateLimited };
      }
      return { kind: "retry", delayMs: retryAfterSec === null ? backoffMs(attempt) : retryAfterSec * 1000 };
    }
    if (status === 404) {
      return {
        kind: "fail",
        error: new ApiError("NOT_FOUND", "指定した対象が Civitai にありません", { upstreamStatus: status }),
      };
    }
    if (status >= 500) {
      return canRetry
        ? { kind: "retry", delayMs: backoffMs(attempt) }
        : {
          kind: "fail",
          error: new ApiError("UPSTREAM_ERROR", "Civitai がエラーを返しました", {
            retryable: true,
            upstreamStatus: status,
          }),
        };
    }
    return {
      kind: "fail",
      error: new ApiError("UPSTREAM_ERROR", "Civitai が要求を受け付けませんでした", {
        retryable: false,
        upstreamStatus: status,
      }),
    };
  }
}

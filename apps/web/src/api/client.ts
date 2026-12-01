// 中継サーバー API のクライアント（CWF-BD-001 C-05、CWF-IF-001）。エラー応答を ApiClientError に変換する。
import {
  type ApiErrorCode,
  type ArchiveInspection,
  type HealthResponse,
  type ImageWorkflowsQuery,
  type ImageWorkflowsResponse,
  type WorkflowSearchQuery,
  type WorkflowSearchResponse,
  isPlainObject,
} from "@cwf/shared";

export type ClientErrorCode = ApiErrorCode | "NETWORK_ERROR" | "INVALID_RESPONSE";

export class ApiClientError extends Error {
  readonly code: ClientErrorCode;
  readonly status: number | null;
  readonly retryable: boolean;
  readonly retryAfterSec: number | null;

  constructor(
    code: ClientErrorCode,
    message: string,
    options: { status?: number | null; retryable?: boolean; retryAfterSec?: number | null } = {},
  ) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.status = options.status ?? null;
    this.retryable = options.retryable ?? false;
    this.retryAfterSec = options.retryAfterSec ?? null;
  }
}

export interface ApiClientOptions {
  /** 中継サーバーの基点。省略すると同じオリジンへ相対パスで送る。 */
  readonly baseUrl?: string;
  readonly fetch?: typeof fetch;
}

type QueryValue = string | number | boolean | readonly string[] | undefined;

function buildQuery(params: Readonly<Record<string, QueryValue>>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) {
      continue;
    }
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      search.set(key, String(value));
    } else {
      for (const item of value) {
        search.append(key, item);
      }
    }
  }
  const text = search.toString();
  return text === "" ? "" : `?${text}`;
}

function errorFromBody(body: unknown, status: number, retryAfter: string | null): ApiClientError {
  const error = isPlainObject(body) && isPlainObject(body.error) ? body.error : null;
  if (error !== null && typeof error.code === "string" && typeof error.message === "string") {
    const retryAfterSec = retryAfter !== null && /^[0-9]+$/.test(retryAfter) ? Number(retryAfter) : null;
    return new ApiClientError(error.code as ApiErrorCode, error.message, {
      status,
      retryable: error.retryable === true,
      retryAfterSec,
    });
  }
  return new ApiClientError("INVALID_RESPONSE", "中継サーバーの応答を解釈できません", { status });
}

export class ApiClient {
  readonly #baseUrl: string;
  readonly #fetch: typeof fetch;

  constructor(options: ApiClientOptions = {}) {
    this.#baseUrl = options.baseUrl?.replace(/\/+$/, "") ?? "";
    // ブラウザの fetch は this を window に束縛して呼ぶ必要があるため、包んで呼ぶ。
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init));
  }

  /** IF-001 */
  searchWorkflows(query: WorkflowSearchQuery, signal?: AbortSignal): Promise<WorkflowSearchResponse> {
    return this.#get(`/api/v1/workflows${buildQuery({ ...query })}`, signal);
  }

  /** IF-002 */
  imageWorkflows(query: ImageWorkflowsQuery, signal?: AbortSignal): Promise<ImageWorkflowsResponse> {
    return this.#get(`/api/v1/image-workflows${buildQuery({ ...query })}`, signal);
  }

  /** IF-003 */
  inspectArchive(
    target: { readonly modelVersionId: number; readonly fileId: number },
    signal?: AbortSignal,
  ): Promise<ArchiveInspection> {
    return this.#get(`/api/v1/archives/${target.modelVersionId}/${target.fileId}`, signal);
  }

  /** IF-004 */
  health(signal?: AbortSignal): Promise<HealthResponse> {
    return this.#get("/api/v1/health", signal);
  }

  async #get<T>(path: string, signal: AbortSignal | undefined): Promise<T> {
    let response: Response;
    try {
      response = await this.#fetch(`${this.#baseUrl}${path}`, { headers: { Accept: "application/json" }, signal });
    } catch (error) {
      if (signal?.aborted === true) {
        throw error;
      }
      throw new ApiClientError("NETWORK_ERROR", "中継サーバーに接続できません", { retryable: true });
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      body = undefined;
    }
    if (!response.ok) {
      throw errorFromBody(body, response.status, response.headers.get("retry-after"));
    }
    if (!isPlainObject(body)) {
      throw new ApiClientError("INVALID_RESPONSE", "中継サーバーの応答を解釈できません", { status: response.status });
    }
    return body as T;
  }
}

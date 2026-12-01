import type { ApiErrorBody, ApiErrorCode } from "@cwf/shared";

/** エラーコードと HTTP 状態コードの対応（CWF-IF-001 §2.3）。 */
const HTTP_STATUS: Readonly<Record<ApiErrorCode, number>> = {
  INVALID_PARAMETER: 400,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  ARCHIVE_TOO_LARGE: 413,
  ARCHIVE_INVALID: 422,
  INTERNAL_ERROR: 500,
  UPSTREAM_ERROR: 502,
  UPSTREAM_RATE_LIMITED: 503,
  UPSTREAM_TIMEOUT: 504,
};

const RETRYABLE_BY_DEFAULT: ReadonlySet<ApiErrorCode> = new Set([
  "INTERNAL_ERROR",
  "UPSTREAM_RATE_LIMITED",
  "UPSTREAM_TIMEOUT",
]);

export interface ApiErrorOptions {
  readonly retryable?: boolean;
  /** Civitai が指示した待ち時間。`UPSTREAM_RATE_LIMITED` の `Retry-After` ヘッダーに使う。 */
  readonly retryAfterSec?: number | null;
  /** Civitai の最後の状態コード（ログ用）。 */
  readonly upstreamStatus?: number | null;
}

/** 利用者へ返すエラー。message にはトークンや応答本文を含めない。 */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly retryable: boolean;
  readonly retryAfterSec: number | null;
  readonly upstreamStatus: number | null;

  constructor(code: ApiErrorCode, message: string, options: ApiErrorOptions = {}) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = HTTP_STATUS[code];
    this.retryable = options.retryable ?? RETRYABLE_BY_DEFAULT.has(code);
    this.retryAfterSec = options.retryAfterSec ?? null;
    this.upstreamStatus = options.upstreamStatus ?? null;
  }

  toBody(): ApiErrorBody {
    return {
      error: {
        code: this.code,
        message: this.message,
        retryable: this.retryable,
      },
    };
  }
}

// 中継サーバー API の受け渡し形式（CWF-IF-001 §4）。ブラウザ（C-05）と中継サーバー（C-06）で共有する。
import type { JsonObject } from "./json.js";

/** IF-001 のリクエスト。 */
export interface WorkflowSearchQuery {
  readonly query?: string;
  readonly baseModels?: readonly string[];
  readonly sort?: WorkflowSort;
  readonly period?: WorkflowPeriod;
  readonly tag?: string;
  readonly username?: string;
  readonly nsfw?: boolean;
  readonly cursor?: string;
  readonly limit: number;
}

export const WORKFLOW_SORTS = [
  "Highest Rated",
  "Most Downloaded",
  "Newest",
] as const;
export type WorkflowSort = (typeof WORKFLOW_SORTS)[number];

export const WORKFLOW_PERIODS = [
  "AllTime",
  "Year",
  "Month",
  "Week",
  "Day",
] as const;
export type WorkflowPeriod = (typeof WORKFLOW_PERIODS)[number];

export interface WorkflowFile {
  readonly fileId: number;
  readonly name: string;
  readonly sizeBytes: number | null;
  readonly isZip: boolean;
}

export interface WorkflowVersion {
  readonly modelVersionId: number;
  readonly name: string;
  readonly baseModel: string | null;
  readonly files: readonly WorkflowFile[];
}

export interface WorkflowLicense {
  readonly allowCommercialUse: readonly string[];
  readonly allowDerivatives: boolean | null;
}

/** IF-001 の `items[]`。 */
export interface WorkflowItem {
  readonly civitaiModelId: number;
  readonly name: string;
  readonly creatorUsername: string | null;
  /** 信頼できない HTML。表示前に無害化する。 */
  readonly descriptionHtml: string | null;
  readonly tags: readonly string[];
  readonly stats: {
    readonly downloadCount: number;
    readonly thumbsUpCount: number;
  };
  readonly thumbnailUrl: string | null;
  readonly license: WorkflowLicense;
  readonly pageUrl: string;
  readonly nsfw?: boolean;
  readonly versions: readonly WorkflowVersion[];
}

/** IF-001 のレスポンス。 */
export interface WorkflowSearchResponse {
  readonly items: readonly WorkflowItem[];
  readonly nextCursor: string | null;
}

/** IF-002 のリクエスト。`modelId`・`modelVersionId`・`baseModels` のうち、ちょうど1つを持つ。 */
export interface ImageWorkflowsQuery {
  readonly modelId?: number;
  readonly modelVersionId?: number;
  readonly baseModels?: readonly string[];
  readonly nsfw?: boolean;
  readonly cursor?: string;
  readonly limit: number;
}

export interface ImageWorkflow {
  readonly civitaiImageId: number;
  readonly imageUrl: string | null;
  readonly civitaiModelVersionId: number | null;
  readonly apiPrompt: JsonObject | null;
  readonly uiWorkflow: JsonObject | null;
}

/** IF-002 のレスポンス。 */
export interface ImageWorkflowsResponse {
  readonly counts: {
    readonly fetched: number;
    readonly withMeta: number;
    readonly withComfy: number;
    readonly invalidComfy: number;
  };
  readonly workflows: readonly ImageWorkflow[];
  readonly nextCursor: string | null;
}

export type ArchiveRejectReason =
  | "PATH_TRAVERSAL"
  | "ABSOLUTE_PATH"
  | "INVALID_NAME";

export interface ArchiveWorkflow {
  readonly entryPath: string;
  readonly apiPrompt: JsonObject | null;
  readonly uiWorkflow: JsonObject | null;
}

/** IF-003 のレスポンス。 */
export interface ArchiveInspection {
  readonly archiveSizeBytes: number;
  readonly entries: readonly { readonly path: string; readonly sizeBytes: number }[];
  readonly rejectedEntries: readonly {
    readonly path: string;
    readonly reason: ArchiveRejectReason;
  }[];
  readonly workflows: readonly ArchiveWorkflow[];
  readonly invalidJsonCount: number;
}

/** IF-004 のレスポンス。 */
export interface HealthResponse {
  readonly status: "ok";
  readonly version: string;
  readonly syncMode: string;
}

/** CWF-IF-001 §2.3 のエラーコード。 */
export type ApiErrorCode =
  | "INVALID_PARAMETER"
  | "NOT_FOUND"
  | "METHOD_NOT_ALLOWED"
  | "ARCHIVE_TOO_LARGE"
  | "ARCHIVE_INVALID"
  | "INTERNAL_ERROR"
  | "UPSTREAM_ERROR"
  | "UPSTREAM_RATE_LIMITED"
  | "UPSTREAM_TIMEOUT";

/** CWF-IF-001 §2.3 のエラー応答。 */
export interface ApiErrorBody {
  readonly error: {
    readonly code: ApiErrorCode;
    readonly message: string;
    readonly retryable: boolean;
  };
}

// API の入力検証（CWF-IF-001 §4）。制約を満たさない値と、未定義のパラメータは INVALID_PARAMETER とする。
import {
  type ImageWorkflowsQuery,
  WORKFLOW_PERIODS,
  WORKFLOW_SORTS,
  type WorkflowPeriod,
  type WorkflowSearchQuery,
  type WorkflowSort,
} from "@cwf/shared";
import { ApiError } from "../errors.js";

const MAX_BASE_MODELS = 10;

function invalid(message: string): ApiError {
  return new ApiError("INVALID_PARAMETER", message);
}

function rejectUnknown(params: URLSearchParams, allowed: ReadonlySet<string>): void {
  for (const key of new Set(params.keys())) {
    if (key === "page") {
      throw invalid("page は使えません。ページ送りには cursor を使ってください");
    }
    if (!allowed.has(key)) {
      throw invalid(`未定義のパラメータです: ${key}`);
    }
  }
}

function single(params: URLSearchParams, key: string): string | undefined {
  const values = params.getAll(key);
  if (values.length > 1) {
    throw invalid(`${key} は1つだけ指定してください`);
  }
  return values[0];
}

function text(params: URLSearchParams, key: string, maxLength: number): string | undefined {
  const value = single(params, key);
  if (value === undefined) {
    return undefined;
  }
  if (value.length < 1 || value.length > maxLength) {
    throw invalid(`${key} は 1〜${maxLength} 文字で指定してください`);
  }
  return value;
}

/** 1 以上の整数。桁数を制限して、安全な整数の範囲に収める。 */
export function parsePositiveInteger(raw: string, key: string): number {
  if (!/^[0-9]{1,15}$/.test(raw) || Number(raw) < 1) {
    throw invalid(`${key} は 1 以上の整数で指定してください`);
  }
  return Number(raw);
}

function integer(params: URLSearchParams, key: string, fallback: number, max: number): number {
  const raw = single(params, key);
  if (raw === undefined) {
    return fallback;
  }
  const value = parsePositiveInteger(raw, key);
  if (value > max) {
    throw invalid(`${key} は 1〜${max} で指定してください`);
  }
  return value;
}

function baseModels(params: URLSearchParams): string[] | undefined {
  const values = params.getAll("baseModels");
  if (values.length === 0) {
    return undefined;
  }
  if (values.length > MAX_BASE_MODELS) {
    throw invalid(`baseModels は最大 ${MAX_BASE_MODELS} 個です`);
  }
  for (const value of values) {
    if (value.length < 1 || value.length > 64) {
      throw invalid("baseModels は 1〜64 文字で指定してください");
    }
  }
  return values;
}

function oneOf<T extends string>(params: URLSearchParams, key: string, allowed: readonly T[]): T | undefined {
  const value = single(params, key);
  if (value === undefined) {
    return undefined;
  }
  const found = allowed.find((candidate) => candidate === value);
  if (found === undefined) {
    throw invalid(`${key} は ${allowed.join(" / ")} のいずれかで指定してください`);
  }
  return found;
}

function optionalBoolean(params: URLSearchParams, key: string): boolean | undefined {
  const value = single(params, key);
  if (value === undefined) {
    return undefined;
  }
  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }
  throw invalid(`${key} は true または false で指定してください`);
}

const SEARCH_KEYS: ReadonlySet<string> = new Set([
  "query",
  "baseModels",
  "sort",
  "period",
  "tag",
  "username",
  "nsfw",
  "cursor",
  "limit",
]);

/** IF-001 のクエリを検証する。 */
export function parseWorkflowSearch(params: URLSearchParams): WorkflowSearchQuery {
  rejectUnknown(params, SEARCH_KEYS);
  const sort: WorkflowSort | undefined = oneOf(params, "sort", WORKFLOW_SORTS);
  const period: WorkflowPeriod | undefined = oneOf(params, "period", WORKFLOW_PERIODS);
  return {
    query: text(params, "query", 200),
    baseModels: baseModels(params),
    sort,
    period,
    tag: text(params, "tag", 64),
    username: text(params, "username", 64),
    nsfw: optionalBoolean(params, "nsfw"),
    cursor: text(params, "cursor", 512),
    limit: integer(params, "limit", 100, 100),
  };
}

const IMAGE_KEYS: ReadonlySet<string> = new Set(["modelId", "modelVersionId", "baseModels", "nsfw", "cursor", "limit"]);

/** IF-002 のクエリを検証する。 */
export function parseImageWorkflows(params: URLSearchParams): ImageWorkflowsQuery {
  rejectUnknown(params, IMAGE_KEYS);
  const modelIdRaw = single(params, "modelId");
  const modelVersionIdRaw = single(params, "modelVersionId");
  const models = baseModels(params);
  const specified = [modelIdRaw, modelVersionIdRaw, models].filter((value) => value !== undefined).length;
  if (specified !== 1) {
    throw invalid("modelId・modelVersionId・baseModels のうち、ちょうど1つを指定してください");
  }
  return {
    modelId: modelIdRaw === undefined ? undefined : parsePositiveInteger(modelIdRaw, "modelId"),
    modelVersionId:
      modelVersionIdRaw === undefined ? undefined : parsePositiveInteger(modelVersionIdRaw, "modelVersionId"),
    baseModels: models,
    nsfw: optionalBoolean(params, "nsfw"),
    cursor: text(params, "cursor", 512),
    limit: integer(params, "limit", 100, 200),
  };
}

// Civitai の応答を CWF-IF-001 の形へ正規化する（CWF-DD-001 F-S04、F-S05）。
// Civitai の応答は信頼できない入力として扱い、型を確かめた値だけを使う。
import {
  type ImageWorkflow,
  type ImageWorkflowsResponse,
  type WorkflowFile,
  type WorkflowItem,
  type WorkflowSearchResponse,
  type WorkflowVersion,
  isNonEmptyString,
  isPlainObject,
  parseComfyMeta,
} from "@cwf/shared";
import { ApiError } from "../errors.js";
import { DESCRIPTION_MAX_CHARS } from "../limits.js";

const PAGE_URL_BASE = "https://civitai.com/models/";

function positiveInteger(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 ? value : null;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

function httpsUrl(value: unknown): string | null {
  return typeof value === "string" && value.startsWith("https://") ? value : null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function nextCursorOf(body: Record<string, unknown>): string | null {
  const metadata = body.metadata;
  if (!isPlainObject(metadata)) {
    return null;
  }
  const cursor = metadata.nextCursor;
  if (isNonEmptyString(cursor)) {
    return cursor;
  }
  return typeof cursor === "number" && Number.isFinite(cursor) ? String(cursor) : null;
}

function itemsOf(body: unknown): { root: Record<string, unknown>; items: unknown[] } {
  if (!isPlainObject(body) || !Array.isArray(body.items)) {
    throw new ApiError("UPSTREAM_ERROR", "Civitai の応答の形が想定と異なります", { retryable: false });
  }
  const items: unknown[] = body.items;
  return { root: body, items };
}

function tagsOf(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const tags: string[] = [];
  for (const tag of value) {
    if (isNonEmptyString(tag)) {
      tags.push(tag);
    } else if (isPlainObject(tag) && isNonEmptyString(tag.name)) {
      tags.push(tag.name);
    }
  }
  return tags;
}

function commercialUseOf(value: unknown): string[] {
  if (isNonEmptyString(value)) {
    return [value];
  }
  return Array.isArray(value) ? value.filter(isNonEmptyString) : [];
}

function normalizeFile(raw: unknown): WorkflowFile | null {
  if (!isPlainObject(raw)) {
    return null;
  }
  const fileId = positiveInteger(raw.id);
  if (fileId === null || !isNonEmptyString(raw.name)) {
    return null;
  }
  const sizeKB = raw.sizeKB;
  const sizeBytes =
    typeof sizeKB === "number" && Number.isFinite(sizeKB) && sizeKB >= 0 ? Math.floor(sizeKB * 1024) : null;
  return {
    fileId,
    name: raw.name,
    sizeBytes,
    isZip: raw.name.toLowerCase().endsWith(".zip"),
  };
}

function normalizeVersion(raw: unknown): WorkflowVersion | null {
  if (!isPlainObject(raw)) {
    return null;
  }
  const modelVersionId = positiveInteger(raw.id);
  if (modelVersionId === null) {
    return null;
  }
  const files = Array.isArray(raw.files) ? raw.files.map(normalizeFile) : [];
  return {
    modelVersionId,
    name: typeof raw.name === "string" ? raw.name : "",
    baseModel: stringOrNull(raw.baseModel),
    files: files.filter((file): file is WorkflowFile => file !== null),
  };
}

/** 最初のモデルバージョンの画像のうち、URL が https:// で始まる最初のもの。 */
function thumbnailOf(rawVersions: unknown[]): string | null {
  const [first] = rawVersions;
  if (!isPlainObject(first) || !Array.isArray(first.images)) {
    return null;
  }
  for (const image of first.images) {
    const url = isPlainObject(image) ? httpsUrl(image.url) : null;
    if (url !== null) {
      return url;
    }
  }
  return null;
}

export function normalizeModel(raw: unknown): WorkflowItem | null {
  if (!isPlainObject(raw)) {
    return null;
  }
  const civitaiModelId = positiveInteger(raw.id);
  if (civitaiModelId === null || !isNonEmptyString(raw.name)) {
    return null;
  }
  const rawVersions: unknown[] = Array.isArray(raw.modelVersions) ? raw.modelVersions : [];
  const stats: Record<string, unknown> = isPlainObject(raw.stats) ? raw.stats : {};
  const creator: Record<string, unknown> = isPlainObject(raw.creator) ? raw.creator : {};
  const description = stringOrNull(raw.description);

  return {
    civitaiModelId,
    name: raw.name,
    creatorUsername: stringOrNull(creator.username),
    descriptionHtml: description === null ? null : description.slice(0, DESCRIPTION_MAX_CHARS),
    tags: tagsOf(raw.tags),
    stats: {
      downloadCount: count(stats.downloadCount),
      thumbsUpCount: count(stats.thumbsUpCount),
    },
    thumbnailUrl: thumbnailOf(rawVersions),
    license: {
      allowCommercialUse: commercialUseOf(raw.allowCommercialUse),
      allowDerivatives: typeof raw.allowDerivatives === "boolean" ? raw.allowDerivatives : null,
    },
    pageUrl: `${PAGE_URL_BASE}${civitaiModelId}`,
    ...(typeof raw.nsfw === "boolean" ? { nsfw: raw.nsfw } : {}),
    versions: rawVersions
      .map(normalizeVersion)
      .filter((version): version is WorkflowVersion => version !== null),
  };
}

/** IF-101 の応答を IF-001 の形にする。必須項目が欠けた要素は捨てる。 */
export function normalizeModelsResponse(body: unknown): WorkflowSearchResponse {
  const { root, items } = itemsOf(body);
  return {
    items: items.map(normalizeModel).filter((item): item is WorkflowItem => item !== null),
    nextCursor: nextCursorOf(root),
  };
}

function modelVersionIdOf(image: Record<string, unknown>): number | null {
  const direct = positiveInteger(image.modelVersionId);
  if (direct !== null) {
    return direct;
  }
  return Array.isArray(image.modelVersionIds) ? positiveInteger(image.modelVersionIds[0]) : null;
}

/**
 * `/api/v1/images` の `meta` は `modelId` 指定時などに `{ id, meta: { ... } }` の入れ子で返ることがある。
 */
function unwrapImageMeta(rawMeta: unknown): Record<string, unknown> | null {
  if (!isPlainObject(rawMeta)) {
    return null;
  }
  if ("meta" in rawMeta && typeof rawMeta.id === "number" && rawMeta.comfy === undefined) {
    return isPlainObject(rawMeta.meta) ? rawMeta.meta : null;
  }
  return rawMeta;
}

/** IF-102 の応答から `meta.comfy` を解析し、IF-002 の形にする。画像ごとの失敗で処理を止めない。 */
export function normalizeImagesResponse(body: unknown): ImageWorkflowsResponse {
  const { root, items } = itemsOf(body);
  let withMeta = 0;
  let withComfy = 0;
  let invalidComfy = 0;
  const workflows: ImageWorkflow[] = [];

  for (const image of items) {
    if (!isPlainObject(image)) {
      continue;
    }
    const meta = unwrapImageMeta(image.meta);
    if (meta === null) {
      continue;
    }
    withMeta += 1;
    const comfy = meta.comfy;
    if (comfy === undefined || comfy === null) {
      continue;
    }
    withComfy += 1;
    const parsed = parseComfyMeta(comfy);
    const civitaiImageId = positiveInteger(image.id);
    if (parsed.status === "invalid" || civitaiImageId === null) {
      invalidComfy += 1;
      continue;
    }
    workflows.push({
      civitaiImageId,
      imageUrl: httpsUrl(image.url),
      civitaiModelVersionId: modelVersionIdOf(image),
      apiPrompt: parsed.apiPrompt,
      uiWorkflow: parsed.uiWorkflow,
    });
  }

  return {
    counts: { fetched: items.length, withMeta, withComfy, invalidComfy },
    workflows,
    nextCursor: nextCursorOf(root),
  };
}

// payload と状態の検証（CWF-DS-001 §2.2〜2.3）。値は JSON の往復を経たものとして検査する。
import { WORKFLOW_PERIODS, WORKFLOW_SORTS, isPlainObject } from "@cwf/shared";
import {
  type AppEvent,
  type AppState,
  PAYLOAD_VERSION,
  SCHEMA_VERSION,
  SEARCH_HISTORY_LIMIT,
  STOP_REASONS,
  itemKeyOf,
} from "./types.js";

type Obj = Record<string, unknown>;

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const ITEM_KEY = /^model:[1-9][0-9]*$/;
const IMAGE_DOC_ID = /^image:([1-9][0-9]*)$/;
const ARCHIVE_DOC_ID = /^archive:([1-9][0-9]*):([1-9][0-9]*):(.+)$/s;
const PAGE_URL_PREFIX = "https://civitai.com/models/";

export const LIMITS = {
  itemsPerEvent: 100,
  documentsPerEvent: 200,
  nameChars: 500,
  creatorChars: 100,
  descriptionChars: 50_000,
  tagChars: 100,
  memoChars: 10_000,
  maxItems: 10_000,
} as const;

function isInt(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}

function isStr(value: unknown, min: number, max: number): value is string {
  return typeof value === "string" && value.length >= min && value.length <= max;
}

function isAnyStr(value: unknown): value is string {
  return typeof value === "string";
}

function isNullOr<T>(check: (value: unknown) => value is T): (value: unknown) => value is T | null {
  return (value: unknown): value is T | null => value === null || check(value);
}

function isArrayOf(value: unknown, check: (element: unknown) => boolean, max = Number.MAX_SAFE_INTEGER): value is unknown[] {
  return Array.isArray(value) && value.length <= max && value.every(check);
}

function isIsoTime(value: unknown): value is string {
  return typeof value === "string" && ISO_TIME.test(value) && !Number.isNaN(Date.parse(value));
}

function isHttpsUrl(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("https://");
}

function isTargetKey(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  return ITEM_KEY.test(value) || (value.startsWith("doc:") && isDocId(value.slice(4)));
}

function isDocId(value: unknown): value is string {
  return typeof value === "string" && (IMAGE_DOC_ID.test(value) || ARCHIVE_DOC_ID.test(value));
}

function isOneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}

function hasUnique<T>(values: readonly T[]): boolean {
  return new Set(values).size === values.length;
}

function isFile(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    isInt(value.fileId, 1) &&
    isStr(value.name, 1, Number.MAX_SAFE_INTEGER) &&
    isNullOr((v): v is number => isInt(v, 0))(value.sizeBytes) &&
    typeof value.isZip === "boolean"
  );
}

function isVersion(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    isInt(value.modelVersionId, 1) &&
    isAnyStr(value.name) &&
    isNullOr(isAnyStr)(value.baseModel) &&
    isArrayOf(value.files, isFile)
  );
}

function isItemPayload(value: unknown): value is Obj {
  if (!isPlainObject(value)) {
    return false;
  }
  const { stats, license } = value;
  return (
    isInt(value.civitaiModelId, 1) &&
    isStr(value.name, 1, LIMITS.nameChars) &&
    isNullOr((v): v is string => isStr(v, 0, LIMITS.creatorChars))(value.creatorUsername) &&
    isNullOr((v): v is string => isStr(v, 0, LIMITS.descriptionChars))(value.descriptionHtml) &&
    isArrayOf(value.tags, (tag) => isStr(tag, 1, LIMITS.tagChars)) &&
    isArrayOf(value.baseModels, isAnyStr) &&
    isPlainObject(stats) &&
    isInt(stats.downloadCount, 0) &&
    isInt(stats.thumbsUpCount, 0) &&
    isNullOr(isHttpsUrl)(value.thumbnailUrl) &&
    isPlainObject(license) &&
    isArrayOf(license.allowCommercialUse, isAnyStr) &&
    (license.allowDerivatives === null || typeof license.allowDerivatives === "boolean") &&
    typeof value.pageUrl === "string" &&
    value.pageUrl.startsWith(PAGE_URL_PREFIX) &&
    (value.nsfw === undefined || typeof value.nsfw === "boolean") &&
    isArrayOf(value.versions, isVersion)
  );
}

function isDependencies(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    isArrayOf(
      value.nodes,
      (node) =>
        isPlainObject(node) &&
        isStr(node.classType, 1, Number.MAX_SAFE_INTEGER) &&
        isNullOr(isAnyStr)(node.packId) &&
        isOneOf(node.category, ["core", "custom", "unknown"]) &&
        isInt(node.count, 1),
    ) &&
    isArrayOf(value.packs, isAnyStr) &&
    isArrayOf(
      value.models,
      (model) => isPlainObject(model) && isStr(model.fileName, 1, Number.MAX_SAFE_INTEGER) && isArrayOf(model.referencedBy, isAnyStr),
    )
  );
}

function isSource(value: unknown, docId: string): boolean {
  if (!isPlainObject(value)) {
    return false;
  }
  if (value.kind === "image") {
    const match = IMAGE_DOC_ID.exec(docId);
    return (
      match !== null &&
      isInt(value.civitaiImageId, 1) &&
      String(value.civitaiImageId) === match[1] &&
      isNullOr(isHttpsUrl)(value.imageUrl) &&
      isNullOr((v): v is number => isInt(v, 1))(value.modelVersionId)
    );
  }
  if (value.kind === "archive") {
    const match = ARCHIVE_DOC_ID.exec(docId);
    return (
      match !== null &&
      isInt(value.modelVersionId, 1) &&
      isInt(value.fileId, 1) &&
      isStr(value.entryPath, 1, Number.MAX_SAFE_INTEGER) &&
      String(value.modelVersionId) === match[1] &&
      String(value.fileId) === match[2] &&
      value.entryPath === match[3]
    );
  }
  return false;
}

function isDocumentPayload(value: unknown): value is Obj {
  return (
    isPlainObject(value) &&
    isDocId(value.docId) &&
    isNullOr((v): v is string => typeof v === "string" && ITEM_KEY.test(v))(value.itemKey) &&
    isSource(value.source, value.docId) &&
    isNullOr(isPlainObject)(value.apiPrompt) &&
    isNullOr(isPlainObject)(value.uiWorkflow) &&
    !(value.apiPrompt === null && value.uiWorkflow === null) &&
    isDependencies(value.dependencies)
  );
}

function isConditions(value: unknown): boolean {
  if (!isPlainObject(value)) {
    return false;
  }
  const allowed = new Set(["query", "baseModels", "sort", "period", "tag", "username", "nsfw"]);
  if (!Object.keys(value).every((key) => allowed.has(key))) {
    return false;
  }
  return (
    (value.query === undefined || isStr(value.query, 1, 200)) &&
    (value.baseModels === undefined || isArrayOf(value.baseModels, (model) => isStr(model, 1, 64), 10)) &&
    (value.sort === undefined || isOneOf(value.sort, WORKFLOW_SORTS)) &&
    (value.period === undefined || isOneOf(value.period, WORKFLOW_PERIODS)) &&
    (value.tag === undefined || isStr(value.tag, 1, 64)) &&
    (value.username === undefined || isStr(value.username, 1, 64)) &&
    (value.nsfw === undefined || typeof value.nsfw === "boolean")
  );
}

function isHistoryEntry(value: unknown): value is Obj {
  if (!isPlainObject(value)) {
    return false;
  }
  const maxItemsOk =
    value.mode === "all"
      ? isInt(value.maxItems, 1, LIMITS.maxItems)
      : value.mode === "onePage" && value.maxItems === null;
  return (
    isIsoTime(value.recordedAt) &&
    isConditions(value.conditions) &&
    maxItemsOk &&
    isOneOf(value.stopReason, STOP_REASONS) &&
    isInt(value.itemCount, 0)
  );
}

function isNote(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    typeof value.favorite === "boolean" &&
    isStr(value.memo, 0, LIMITS.memoChars) &&
    isIsoTime(value.updatedAt)
  );
}

/** 状態（書き出しファイルの `state` と `state.imported` の `state`）を検証する。 */
export function isAppState(value: unknown): value is AppState {
  if (!isPlainObject(value) || value.schemaVersion !== SCHEMA_VERSION) {
    return false;
  }
  const { items, documents, notes, searchHistory } = value;
  if (!isPlainObject(items) || !isPlainObject(documents) || !isPlainObject(notes)) {
    return false;
  }
  for (const [key, item] of Object.entries(items)) {
    if (!isItemPayload(item) || !isIsoTime(item.fetchedAt) || key !== itemKeyOf(item.civitaiModelId as number)) {
      return false;
    }
  }
  for (const [key, document] of Object.entries(documents)) {
    if (!isDocumentPayload(document) || !isIsoTime(document.attachedAt) || key !== document.docId) {
      return false;
    }
  }
  for (const [key, note] of Object.entries(notes)) {
    if (!isTargetKey(key) || !isNote(note)) {
      return false;
    }
  }
  return isArrayOf(searchHistory, isHistoryEntry, SEARCH_HISTORY_LIMIT);
}

/** イベントの payload を検証する。知らない種類・新しい版・形の合わないものは null。 */
export function parseAppEvent(payload: unknown): AppEvent | null {
  if (!isPlainObject(payload) || payload.v !== PAYLOAD_VERSION) {
    return null;
  }
  const event = payload as unknown as AppEvent;
  switch (payload.type) {
    case "collection.itemsUpserted": {
      const { items } = payload;
      return isIsoTime(payload.fetchedAt) &&
        isArrayOf(items, isItemPayload, LIMITS.itemsPerEvent) &&
        hasUnique(items.map((item) => (item as Obj).civitaiModelId))
        ? event
        : null;
    }
    case "collection.workflowsAttached": {
      const { documents } = payload;
      return isIsoTime(payload.attachedAt) &&
        Array.isArray(documents) &&
        documents.length >= 1 &&
        isArrayOf(documents, isDocumentPayload, LIMITS.documentsPerEvent) &&
        hasUnique(documents.map((document) => (document as Obj).docId))
        ? event
        : null;
    }
    case "note.favoriteSet":
      return isTargetKey(payload.targetKey) && typeof payload.favorite === "boolean" && isIsoTime(payload.updatedAt)
        ? event
        : null;
    case "note.memoSet":
      return isTargetKey(payload.targetKey) && isStr(payload.memo, 0, LIMITS.memoChars) && isIsoTime(payload.updatedAt)
        ? event
        : null;
    case "searchHistory.recorded":
      return isHistoryEntry(payload) ? event : null;
    case "state.imported":
      return isIsoTime(payload.importedAt) && isAppState(payload.state) ? event : null;
    default:
      return null;
  }
}

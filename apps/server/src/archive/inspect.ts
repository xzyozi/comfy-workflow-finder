// 配布 zip の検査（CWF-DD-001 F-S03）。
// zip はメモリ上だけで扱い、ディスクへ書き出さない。エントリを実行・インポートしない。
import {
  type ArchiveInspection,
  type ArchiveRejectReason,
  type ArchiveWorkflow,
  type JsonObject,
  classifyWorkflowJson,
  isPlainObject,
  parseJsonOrUndefined,
} from "@cwf/shared";
import { Unzip, UnzipInflate, unzipSync } from "fflate";
import { ApiError } from "../errors.js";
import { ARCHIVE_MAX_ENTRIES, ARCHIVE_MAX_TOTAL_BYTES, JSON_ENTRY_MAX_BYTES } from "../limits.js";

export interface ArchiveLimits {
  readonly maxEntries: number;
  readonly maxTotalBytes: number;
  readonly maxJsonEntryBytes: number;
}

export const DEFAULT_ARCHIVE_LIMITS: ArchiveLimits = {
  maxEntries: ARCHIVE_MAX_ENTRIES,
  maxTotalBytes: ARCHIVE_MAX_TOTAL_BYTES,
  maxJsonEntryBytes: JSON_ENTRY_MAX_BYTES,
};

/** zip の取得元。CivitaiClient が実装する。 */
export interface ArchiveSource {
  getJson(ifId: "IF-103", path: string, params: Record<string, never>, requestId: string): Promise<unknown>;
  getBytes(url: string, maxBytes: number, requestId: string): Promise<Uint8Array>;
}

/** エントリ名を検査する。受け入れる場合は null を返す。 */
export function rejectReasonOf(name: string): ArchiveRejectReason | null {
  const path = name.replace(/\\/g, "/");
  if (path.split("/").includes("..")) {
    return "PATH_TRAVERSAL";
  }
  if (path.startsWith("/") || /^[A-Za-z]:/.test(path)) {
    return "ABSOLUTE_PATH";
  }
  for (const char of path) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) {
      return "INVALID_NAME";
    }
  }
  return null;
}

function invalidArchive(message: string): ApiError {
  return new ApiError("ARCHIVE_INVALID", message);
}

interface ListedEntry {
  readonly name: string;
  readonly originalSize: number;
}

/** 中央ディレクトリからエントリの一覧を読む。中身は展開しない。 */
function listEntries(bytes: Uint8Array): ListedEntry[] {
  const listed: ListedEntry[] = [];
  try {
    unzipSync(bytes, {
      filter: (file) => {
        listed.push({ name: file.name, originalSize: file.originalSize });
        return false;
      },
    });
  } catch {
    throw invalidArchive("zip として読めません");
  }
  return listed;
}

/**
 * 指定したエントリだけを展開する。展開中に実際のバイト数を数え、上限を超えたら打ち切る。
 * 戻り値に含まれないエントリは、上限超過または展開の失敗。
 */
function extractEntries(bytes: Uint8Array, names: ReadonlySet<string>, maxBytes: number): Map<string, Uint8Array> {
  const extracted = new Map<string, Uint8Array>();
  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  unzip.onfile = (file) => {
    if (!names.has(file.name) || extracted.has(file.name)) {
      // 対象外のエントリは展開しない。読み飛ばしの途中で呼ばれても何もしない。
      file.ondata = () => undefined;
      return;
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    let aborted = false;
    file.ondata = (error, chunk, final) => {
      if (aborted) {
        return;
      }
      if (error !== null) {
        aborted = true;
        return;
      }
      total += chunk.byteLength;
      if (total > maxBytes) {
        aborted = true;
        file.terminate();
        return;
      }
      chunks.push(chunk);
      if (final) {
        const data = new Uint8Array(total);
        let offset = 0;
        for (const part of chunks) {
          data.set(part, offset);
          offset += part.byteLength;
        }
        extracted.set(file.name, data);
      }
    };
    try {
      file.start();
    } catch {
      // 対応していない圧縮方式など。このエントリは解析できなかったものとして数える。
      aborted = true;
    }
  };
  try {
    unzip.push(bytes, true);
  } catch {
    // 途中で読めなくなった場合も、それまでに展開できたエントリは使う。
  }
  return extracted;
}

const decoder = new TextDecoder("utf-8", { fatal: true });

function workflowOf(entryPath: string, data: Uint8Array): ArchiveWorkflow | "unknown" | "invalid" {
  let text: string;
  try {
    // 先頭の BOM は TextDecoder が取り除く。
    text = decoder.decode(data);
  } catch {
    return "invalid";
  }
  const value = parseJsonOrUndefined(text);
  if (value === undefined) {
    return "invalid";
  }
  const format = classifyWorkflowJson(value);
  if (format === "unknown") {
    return "unknown";
  }
  const json = value as JsonObject;
  return {
    entryPath,
    apiPrompt: format === "api" ? json : null,
    uiWorkflow: format === "ui" ? json : null,
  };
}

/** 取得済みの zip を検査する（F-S03 の手順 5〜7）。 */
export function inspectZipBytes(
  bytes: Uint8Array,
  limits: ArchiveLimits = DEFAULT_ARCHIVE_LIMITS,
): ArchiveInspection {
  const listed = listEntries(bytes);
  if (listed.length > limits.maxEntries) {
    throw invalidArchive("zip のエントリ数が上限を超えています");
  }
  const totalBytes = listed.reduce((sum, entry) => sum + entry.originalSize, 0);
  if (totalBytes > limits.maxTotalBytes) {
    throw invalidArchive("zip の展開後の合計サイズが上限を超えています");
  }

  const entries: { path: string; sizeBytes: number }[] = [];
  const rejectedEntries: { path: string; reason: ArchiveRejectReason }[] = [];
  const jsonEntries: ListedEntry[] = [];
  for (const entry of listed) {
    const reason = rejectReasonOf(entry.name);
    if (reason !== null) {
      rejectedEntries.push({ path: entry.name, reason });
      continue;
    }
    const path = entry.name.replace(/\\/g, "/");
    if (path.endsWith("/")) {
      continue;
    }
    entries.push({ path, sizeBytes: entry.originalSize });
    if (path.toLowerCase().endsWith(".json")) {
      jsonEntries.push(entry);
    }
  }

  let invalidJsonCount = 0;
  const targets = new Set<string>();
  for (const entry of jsonEntries) {
    if (entry.originalSize > limits.maxJsonEntryBytes) {
      invalidJsonCount += 1;
    } else {
      targets.add(entry.name);
    }
  }

  const extracted = targets.size === 0 ? new Map<string, Uint8Array>() : extractEntries(bytes, targets, limits.maxJsonEntryBytes);
  const workflows: ArchiveWorkflow[] = [];
  for (const name of targets) {
    const data = extracted.get(name);
    if (data === undefined) {
      invalidJsonCount += 1;
      continue;
    }
    const result = workflowOf(name.replace(/\\/g, "/"), data);
    if (result === "invalid") {
      invalidJsonCount += 1;
    } else if (result !== "unknown") {
      workflows.push(result);
    }
  }

  return { archiveSizeBytes: bytes.byteLength, entries, rejectedEntries, workflows, invalidJsonCount };
}

function findFile(version: unknown, fileId: number): Record<string, unknown> | null {
  if (!isPlainObject(version) || !Array.isArray(version.files)) {
    return null;
  }
  for (const file of version.files) {
    if (isPlainObject(file) && file.id === fileId) {
      return file;
    }
  }
  return null;
}

/** 配布 zip を取得して検査する（F-S03）。 */
export async function inspectArchive(
  source: ArchiveSource,
  params: { readonly modelVersionId: number; readonly fileId: number; readonly maxBytes: number },
  requestId: string,
  limits: ArchiveLimits = DEFAULT_ARCHIVE_LIMITS,
): Promise<ArchiveInspection> {
  const version = await source.getJson("IF-103", `/api/v1/model-versions/${params.modelVersionId}`, {}, requestId);
  const file = findFile(version, params.fileId);
  if (file === null) {
    throw new ApiError("NOT_FOUND", "指定したファイルがありません");
  }
  const name = typeof file.name === "string" ? file.name : "";
  if (!name.toLowerCase().endsWith(".zip")) {
    throw invalidArchive("指定したファイルは zip ではありません");
  }
  const sizeKB = file.sizeKB;
  if (typeof sizeKB === "number" && Number.isFinite(sizeKB) && Math.floor(sizeKB * 1024) > params.maxBytes) {
    throw new ApiError("ARCHIVE_TOO_LARGE", "配布ファイルが上限サイズを超えています");
  }
  if (typeof file.downloadUrl !== "string") {
    throw new ApiError("UPSTREAM_ERROR", "配布ファイルの URL がありません");
  }
  const bytes = await source.getBytes(file.downloadUrl, params.maxBytes, requestId);
  return inspectZipBytes(bytes, limits);
}

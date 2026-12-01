// 書き出し・読み込み（CWF-DD-001 F-W04、CWF-DS-001 §2.3）。
import { parseJsonOrUndefined, isPlainObject } from "@cwf/shared";
import { isAppState } from "../state/schema.js";
import type { AppState } from "../state/types.js";

export const EXPORT_FORMAT = "comfy-workflow-finder.export";
export const EXPORT_FORMAT_VERSION = 1;
/** 読み込むファイルの大きさの上限（CWF-DS-001 §2.3）。 */
export const MAX_IMPORT_BYTES = 209_715_200;

export interface ExportFile {
  readonly format: typeof EXPORT_FORMAT;
  readonly formatVersion: typeof EXPORT_FORMAT_VERSION;
  readonly exportedAt: string;
  readonly appVersion: string;
  readonly state: AppState;
}

export function createExportFile(state: AppState, options: { readonly now: Date; readonly appVersion: string }): ExportFile {
  return {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    exportedAt: options.now.toISOString(),
    appVersion: options.appVersion,
    state,
  };
}

/** 2スペースの字下げをした UTF-8 の JSON（末尾は改行）。 */
export function serializeExportFile(file: ExportFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** `comfy-workflow-finder-YYYYMMDD-HHMMSS.json`（UTC）。 */
export function exportFileName(date: Date): string {
  const day = `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
  const time = `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`;
  return `comfy-workflow-finder-${day}-${time}.json`;
}

export type ImportResult =
  | { readonly ok: true; readonly state: AppState; readonly exportedAt: string }
  | { readonly ok: false; readonly reason: string };

/** 書き出しファイルを検証する。検証に失敗したら、状態を変えずに理由を返す。 */
export function parseImportText(text: string): ImportResult {
  const value = parseJsonOrUndefined(text);
  if (!isPlainObject(value)) {
    return { ok: false, reason: "JSON として読めません" };
  }
  if (value.format !== EXPORT_FORMAT) {
    return { ok: false, reason: "comfy-workflow-finder の書き出しファイルではありません" };
  }
  if (typeof value.formatVersion !== "number" || value.formatVersion > EXPORT_FORMAT_VERSION) {
    return { ok: false, reason: "このアプリより新しい版で書き出されたファイルです" };
  }
  if (value.formatVersion !== EXPORT_FORMAT_VERSION) {
    return { ok: false, reason: "対応していない版のファイルです" };
  }
  if (typeof value.exportedAt !== "string" || !isAppState(value.state)) {
    return { ok: false, reason: "ファイルの内容が正しくありません" };
  }
  return { ok: true, state: value.state, exportedAt: value.exportedAt };
}

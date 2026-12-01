import { type JsonObject, isPlainObject, parseJsonOrUndefined } from "./json.js";
import { classifyWorkflowJson } from "./workflow-format.js";

/** `meta.comfy` の解析結果（CWF-DD-001 F-C01）。 */
export type ComfyMetaResult =
  | {
    readonly status: "ok";
    readonly apiPrompt: JsonObject | null;
    readonly uiWorkflow: JsonObject | null;
  }
  | { readonly status: "invalid" };

const INVALID: ComfyMetaResult = { status: "invalid" };

function decodeJsonOrObject(value: unknown): unknown {
  return typeof value === "string" ? parseJsonOrUndefined(value) : value;
}

/**
 * 画像メタデータの `meta.comfy` から、実行用形式（prompt）と画面用形式（workflow）を取り出す。
 * JSON 文字列とオブジェクトの両方を受け付け、例外を投げない。
 */
export function parseComfyMeta(input: unknown): ComfyMetaResult {
  const root = decodeJsonOrObject(input);
  if (!isPlainObject(root)) {
    return INVALID;
  }

  const prompt = decodeJsonOrObject(root.prompt);
  const workflow = decodeJsonOrObject(root.workflow);
  // 判定で配列でないオブジェクトだと確かめた値だけを使う。JSON 由来の値なので JsonObject として扱える。
  const apiPrompt =
    classifyWorkflowJson(prompt) === "api" ? (prompt as JsonObject) : null;
  const uiWorkflow =
    classifyWorkflowJson(workflow) === "ui" ? (workflow as JsonObject) : null;

  if (apiPrompt === null && uiWorkflow === null) {
    return INVALID;
  }
  return { status: "ok", apiPrompt, uiWorkflow };
}

import { isNonEmptyString, isPlainObject } from "./json.js";

/** ワークフロー JSON の形式（CWF-DD-001 F-C02）。 */
export type WorkflowFormat = "ui" | "api" | "unknown";

function isApiNode(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    isNonEmptyString(value.class_type) &&
    isPlainObject(value.inputs)
  );
}

/**
 * 任意の JSON 値が、画面用形式（ui）・実行用形式（api）・どちらでもない（unknown）かを判定する。
 * 例外を投げない。
 */
export function classifyWorkflowJson(value: unknown): WorkflowFormat {
  if (!isPlainObject(value)) {
    return "unknown";
  }
  if (Array.isArray(value.nodes) && Array.isArray(value.links)) {
    return "ui";
  }
  const nodes = Object.values(value);
  if (nodes.length > 0 && nodes.every(isApiNode)) {
    return "api";
  }
  return "unknown";
}

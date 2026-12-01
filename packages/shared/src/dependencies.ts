import {
  type JsonObject,
  isNonEmptyString,
  isPlainObject,
} from "./json.js";

/** ComfyUI 本体のノードに記録されるパックの識別子。 */
export const CORE_PACK_ID = "comfy-core";

/** モデルファイルとみなす拡張子（小文字）。 */
export const MODEL_FILE_EXTENSIONS: readonly string[] = [
  ".safetensors",
  ".ckpt",
  ".pt",
  ".pth",
  ".bin",
  ".gguf",
  ".sft",
  ".onnx",
];

export type NodeCategory = "core" | "custom" | "unknown";

export interface DependencyNode {
  readonly classType: string;
  readonly packId: string | null;
  readonly category: NodeCategory;
  readonly count: number;
}

export interface ModelReference {
  readonly fileName: string;
  readonly referencedBy: readonly string[];
}

/** 依存関係の一覧（CWF-DD-001 §2.4）。 */
export interface DependencySummary {
  readonly nodes: readonly DependencyNode[];
  readonly packs: readonly string[];
  readonly models: readonly ModelReference[];
}

export interface WorkflowPair {
  readonly apiPrompt: JsonObject | null;
  readonly uiWorkflow: JsonObject | null;
}

interface Collected {
  readonly counts: Map<string, number>;
  readonly packIds: Map<string, string>;
  readonly models: Map<string, Set<string>>;
}

function emptyCollected(): Collected {
  return { counts: new Map(), packIds: new Map(), models: new Map() };
}

/** 環境に依存しない並び順（UTF-16 のコード単位順）。 */
function compareText(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  return a > b ? 1 : 0;
}

function increment(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

function normalizeModelFileName(value: string): string | null {
  const fileName = value.trim().replace(/\\/g, "/");
  if (fileName.length === 0) {
    return null;
  }
  const lower = fileName.toLowerCase();
  return MODEL_FILE_EXTENSIONS.some((ext) => lower.endsWith(ext))
    ? fileName
    : null;
}

function addModel(
  models: Map<string, Set<string>>,
  value: unknown,
  classType: string,
): void {
  if (typeof value !== "string") {
    return;
  }
  const fileName = normalizeModelFileName(value);
  if (fileName === null) {
    return;
  }
  const referencedBy = models.get(fileName) ?? new Set<string>();
  referencedBy.add(classType);
  models.set(fileName, referencedBy);
}

/** 画面用形式の `widgets_values` は配列またはオブジェクト。どちらの値も対象にする。 */
function widgetValues(value: unknown): unknown[] {
  if (Array.isArray(value)) {
    return value;
  }
  return isPlainObject(value) ? Object.values(value) : [];
}

/** パックの識別子。`cnr_id` を優先し、なければ `aux_id` を使う。 */
function packIdOf(properties: Record<string, unknown>): string | null {
  if (isNonEmptyString(properties.cnr_id)) {
    return properties.cnr_id;
  }
  return isNonEmptyString(properties.aux_id) ? properties.aux_id : null;
}

function subgraphsOf(uiWorkflow: JsonObject): Record<string, unknown>[] {
  const definitions = uiWorkflow.definitions;
  if (!isPlainObject(definitions) || !Array.isArray(definitions.subgraphs)) {
    return [];
  }
  const subgraphs: unknown[] = definitions.subgraphs;
  return subgraphs.filter(isPlainObject);
}

function collectUiNodes(uiWorkflow: JsonObject | null): Collected {
  const collected = emptyCollected();
  if (uiWorkflow === null) {
    return collected;
  }

  const subgraphs = subgraphsOf(uiWorkflow);
  const subgraphIds = new Set(
    subgraphs.map((subgraph) => subgraph.id).filter(isNonEmptyString),
  );
  const nodeLists = [
    uiWorkflow.nodes,
    ...subgraphs.map((subgraph) => subgraph.nodes),
  ];

  for (const list of nodeLists) {
    if (!Array.isArray(list)) {
      continue;
    }
    for (const node of list) {
      if (!isPlainObject(node) || !isNonEmptyString(node.type)) {
        continue;
      }
      const classType = node.type;
      // サブグラフを呼び出すノードは、中のノードを別に数えるため数えない。
      if (subgraphIds.has(classType)) {
        continue;
      }
      increment(collected.counts, classType);

      const properties: Record<string, unknown> = isPlainObject(node.properties)
        ? node.properties
        : {};
      const packId = packIdOf(properties);
      if (packId !== null && !collected.packIds.has(classType)) {
        collected.packIds.set(classType, packId);
      }

      for (const value of widgetValues(node.widgets_values)) {
        addModel(collected.models, value, classType);
      }
      if (Array.isArray(properties.models)) {
        for (const model of properties.models) {
          if (isPlainObject(model)) {
            addModel(collected.models, model.name, classType);
          }
        }
      }
    }
  }
  return collected;
}

function collectApiNodes(apiPrompt: JsonObject | null): Collected {
  const collected = emptyCollected();
  if (apiPrompt === null) {
    return collected;
  }
  for (const node of Object.values(apiPrompt)) {
    if (!isPlainObject(node) || !isNonEmptyString(node.class_type)) {
      continue;
    }
    const classType = node.class_type;
    increment(collected.counts, classType);
    if (isPlainObject(node.inputs)) {
      for (const value of Object.values(node.inputs)) {
        addModel(collected.models, value, classType);
      }
    }
  }
  return collected;
}

function categoryOf(packId: string | null): NodeCategory {
  if (packId === null) {
    return "unknown";
  }
  return packId === CORE_PACK_ID ? "core" : "custom";
}

/**
 * ワークフローから、ノードの種類、カスタムノードパック、モデルファイル名を取り出す（CWF-DD-001 F-C03）。
 * 例外を投げない。各一覧は名前の昇順に並べる。
 */
export function extractDependencies(workflow: WorkflowPair): DependencySummary {
  const ui = collectUiNodes(workflow.uiWorkflow);
  const api = collectApiNodes(workflow.apiPrompt);

  const classTypes = [
    ...new Set([...ui.counts.keys(), ...api.counts.keys()]),
  ].sort(compareText);
  const nodes = classTypes.map((classType): DependencyNode => {
    // 実行用形式にはパックの識別子がないため、画面用形式の識別子を使う。
    const packId = ui.packIds.get(classType) ?? null;
    // 両方の形式は同じグラフを表すため、多い方の出現数を採る。
    const count = Math.max(
      ui.counts.get(classType) ?? 0,
      api.counts.get(classType) ?? 0,
    );
    return { classType, packId, category: categoryOf(packId), count };
  });

  const packs = [
    ...new Set(
      nodes
        .map((node) => node.packId)
        .filter(
          (packId): packId is string =>
            packId !== null && packId !== CORE_PACK_ID,
        ),
    ),
  ].sort(compareText);

  const modelRefs = new Map<string, Set<string>>();
  for (const source of [ui.models, api.models]) {
    for (const [fileName, referencedBy] of source) {
      const merged = modelRefs.get(fileName) ?? new Set<string>();
      for (const classType of referencedBy) {
        merged.add(classType);
      }
      modelRefs.set(fileName, merged);
    }
  }
  const models = [...modelRefs.keys()].sort(compareText).map(
    (fileName): ModelReference => ({
      fileName,
      referencedBy: [...(modelRefs.get(fileName) ?? [])].sort(compareText),
    }),
  );

  return { nodes, packs, models };
}

// 収集結果の横断検索（CWF-DD-001 F-W02）。中継サーバーへ通信しない。
import { type AppState, type DocumentRecord, type ItemRecord, docTargetKeyOf } from "../state/types.js";

export interface SearchQuery {
  readonly keywords?: string;
  /** 指定したパックをすべて使う検索単位だけを残す。 */
  readonly packIds?: readonly string[];
  readonly baseModel?: string | null;
  readonly favoritesOnly?: boolean;
  /** false を指定すると item.nsfw === true を除外する。省略時は除外しない。 */
  readonly includeNsfw?: boolean;
}

/** 検索単位。Civitai のモデル、またはモデルに紐づかないワークフロー文書。 */
export interface SearchUnit {
  /** `model:{civitaiModelId}` または `doc:{docId}`（お気に入り・メモのキーと同じ）。 */
  readonly key: string;
  readonly kind: "model" | "doc";
  readonly item: ItemRecord | null;
  readonly documents: readonly DocumentRecord[];
  readonly packs: readonly string[];
  readonly baseModels: readonly string[];
  readonly downloadCount: number;
}

interface IndexedUnit {
  readonly unit: SearchUnit;
  readonly text: string;
}

/** Unicode 正規化（NFKC）と小文字化。 */
export function normalizeText(value: string): string {
  return value.normalize("NFKC").toLowerCase();
}

/** 説明文 HTML からタグを除いた文字列。表示には使わない（索引だけに使う）。 */
export function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, " ");
}

function dependencyTexts(documents: readonly DocumentRecord[]): string[] {
  const texts: string[] = [];
  for (const document of documents) {
    for (const node of document.dependencies.nodes) {
      texts.push(node.classType);
      if (node.packId !== null) {
        texts.push(node.packId);
      }
    }
    for (const model of document.dependencies.models) {
      texts.push(model.fileName);
    }
  }
  return texts;
}

function packsOf(documents: readonly DocumentRecord[]): string[] {
  return [...new Set(documents.flatMap((document) => document.dependencies.packs))].sort();
}

function indexUnit(unit: SearchUnit, extraTexts: readonly string[]): IndexedUnit {
  return { unit, text: normalizeText([...extraTexts, ...dependencyTexts(unit.documents)].join("\n")) };
}

/** 状態から検索単位と索引を作る。 */
export function buildSearchIndex(state: AppState): IndexedUnit[] {
  const documentsByItem = new Map<string, DocumentRecord[]>();
  const orphanDocuments: DocumentRecord[] = [];
  for (const document of Object.values(state.documents)) {
    if (document.itemKey !== null && state.items[document.itemKey] !== undefined) {
      const list = documentsByItem.get(document.itemKey) ?? [];
      list.push(document);
      documentsByItem.set(document.itemKey, list);
    } else {
      orphanDocuments.push(document);
    }
  }

  const units: IndexedUnit[] = [];
  for (const [key, item] of Object.entries(state.items)) {
    const documents = documentsByItem.get(key) ?? [];
    const unit: SearchUnit = {
      key,
      kind: "model",
      item,
      documents,
      packs: packsOf(documents),
      baseModels: item.baseModels,
      downloadCount: item.stats.downloadCount,
    };
    units.push(
      indexUnit(unit, [item.name, stripTags(item.descriptionHtml ?? ""), ...item.tags, ...item.baseModels]),
    );
  }
  for (const document of orphanDocuments) {
    const documents = [document];
    const entryName = document.source.kind === "archive" ? document.source.entryPath : "";
    const unit: SearchUnit = {
      key: docTargetKeyOf(document.docId),
      kind: "doc",
      item: null,
      documents,
      packs: packsOf(documents),
      baseModels: [],
      downloadCount: 0,
    };
    units.push(indexUnit(unit, [document.docId, entryName]));
  }
  return units;
}

function compareUnits(a: SearchUnit, b: SearchUnit): number {
  if (a.downloadCount !== b.downloadCount) {
    return b.downloadCount - a.downloadCount;
  }
  if (a.key < b.key) {
    return -1;
  }
  return a.key > b.key ? 1 : 0;
}

/**
 * 収集結果を検索する。状態の items と documents の参照が前回と同じなら、前回の索引を使う。
 * お気に入りは検索のたびに notes から判定するため、お気に入りの変更で索引を作り直さない。
 */
export class CollectionSearcher {
  #cache: {
    readonly items: AppState["items"];
    readonly documents: AppState["documents"];
    readonly index: IndexedUnit[];
  } | null = null;

  search(state: AppState, query: SearchQuery = {}): SearchUnit[] {
    const index = this.#indexFor(state);
    const terms = normalizeText(query.keywords ?? "")
      .split(/\s+/)
      .filter((term) => term !== "");
    const packIds = query.packIds ?? [];
    const baseModel = query.baseModel ?? null;

    const matched: SearchUnit[] = [];
    for (const { unit, text } of index) {
      if (!terms.every((term) => text.includes(term))) {
        continue;
      }
      if (!packIds.every((packId) => unit.packs.includes(packId))) {
        continue;
      }
      if (baseModel !== null && !unit.baseModels.includes(baseModel)) {
        continue;
      }
      if (query.favoritesOnly === true && state.notes[unit.key]?.favorite !== true) {
        continue;
      }
      if (query.includeNsfw === false && unit.item?.nsfw === true) {
        continue;
      }
      matched.push(unit);
    }
    return matched.sort(compareUnits);
  }

  #indexFor(state: AppState): IndexedUnit[] {
    const cache = this.#cache;
    if (cache !== null && cache.items === state.items && cache.documents === state.documents) {
      return cache.index;
    }
    const index = buildSearchIndex(state);
    this.#cache = { items: state.items, documents: state.documents, index };
    return index;
  }
}

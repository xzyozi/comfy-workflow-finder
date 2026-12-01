// Reducer（CWF-DD-001 F-W03、CWF-DS-001 §2.2）。純粋関数で、同じ状態と同じイベントから常に同じ状態を返す。
// 同期処理（SyncEngine、@csu/transport-http、apps/web/src/sync）を参照しない（NFR-08）。
import type { StoredEvent } from "@csu/core";
import { parseAppEvent } from "./schema.js";
import {
  type AppState,
  type DocumentRecord,
  type ItemRecord,
  type NoteRecord,
  SEARCH_HISTORY_LIMIT,
  itemKeyOf,
} from "./types.js";

function setNote(
  notes: AppState["notes"],
  targetKey: string,
  change: Partial<Pick<NoteRecord, "favorite" | "memo">>,
  updatedAt: string,
): AppState["notes"] {
  const current = notes[targetKey] ?? { favorite: false, memo: "", updatedAt };
  const next: NoteRecord = { ...current, ...change, updatedAt };
  const { [targetKey]: _removed, ...rest } = notes;
  // お気に入りでなく、メモも空のものは残さない（CWF-DS-001 §2.2）。
  if (!next.favorite && next.memo === "") {
    return rest;
  }
  return { ...rest, [targetKey]: next };
}

/** 未知の種類、新しい版、形の合わないイベントは無視し、状態をそのまま返す。 */
export function reduceAppState(state: AppState, event: StoredEvent): AppState {
  const parsed = parseAppEvent(event.payload);
  if (parsed === null) {
    return state;
  }

  switch (parsed.type) {
    case "collection.itemsUpserted": {
      if (parsed.items.length === 0) {
        return state;
      }
      const items: Record<string, ItemRecord> = { ...state.items };
      for (const item of parsed.items) {
        items[itemKeyOf(item.civitaiModelId)] = { ...item, fetchedAt: parsed.fetchedAt };
      }
      return { ...state, items };
    }
    case "collection.workflowsAttached": {
      const documents: Record<string, DocumentRecord> = { ...state.documents };
      for (const document of parsed.documents) {
        documents[document.docId] = { ...document, attachedAt: parsed.attachedAt };
      }
      return { ...state, documents };
    }
    case "note.favoriteSet":
      return {
        ...state,
        notes: setNote(state.notes, parsed.targetKey, { favorite: parsed.favorite }, parsed.updatedAt),
      };
    case "note.memoSet":
      return {
        ...state,
        notes: setNote(state.notes, parsed.targetKey, { memo: parsed.memo }, parsed.updatedAt),
      };
    case "searchHistory.recorded": {
      const { type: _type, v: _v, ...entry } = parsed;
      return {
        ...state,
        searchHistory: [entry, ...state.searchHistory].slice(0, SEARCH_HISTORY_LIMIT),
      };
    }
    case "state.imported":
      return parsed.state;
  }
}

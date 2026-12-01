// 状態とイベントの payload の型（CWF-DS-001 §2.2〜2.3）。
import type {
  DependencySummary,
  JsonObject,
  WorkflowItem,
  WorkflowSearchQuery,
} from "@cwf/shared";

export const SCHEMA_VERSION = 1;
export const PAYLOAD_VERSION = 1;
/** 検索履歴の保持件数（CWF-DD-001 §1.3）。 */
export const SEARCH_HISTORY_LIMIT = 100;

/** `collection.itemsUpserted` の要素。IF-001 の項目に `baseModels` を加えたもの。 */
export type ItemPayload = WorkflowItem & { readonly baseModels: readonly string[] };

export type ItemRecord = ItemPayload & { readonly fetchedAt: string };

export type DocumentSource =
  | {
      readonly kind: "image";
      readonly civitaiImageId: number;
      readonly imageUrl: string | null;
      readonly modelVersionId: number | null;
    }
  | {
      readonly kind: "archive";
      readonly modelVersionId: number;
      readonly fileId: number;
      readonly entryPath: string;
    };

/** 追加するワークフロー文書。依存関係は窓口（AppStore）が計算する。 */
export interface NewDocument {
  readonly docId: string;
  readonly itemKey: string | null;
  readonly source: DocumentSource;
  readonly apiPrompt: JsonObject | null;
  readonly uiWorkflow: JsonObject | null;
}

export type DocumentPayload = NewDocument & { readonly dependencies: DependencySummary };

export type DocumentRecord = DocumentPayload & { readonly attachedAt: string };

export interface NoteRecord {
  readonly favorite: boolean;
  readonly memo: string;
  readonly updatedAt: string;
}

/** 検索条件（IF-001 のパラメータから cursor と limit を除いたもの）。 */
export type SearchConditions = Omit<WorkflowSearchQuery, "cursor" | "limit">;

export type CollectionMode = "onePage" | "all";

export const STOP_REASONS = [
  "COMPLETED",
  "MAX_ITEMS_REACHED",
  "EMPTY_PAGES_LIMIT",
  "CURSOR_LOOP",
  "CANCELLED",
  "ERROR",
] as const;
export type StopReason = (typeof STOP_REASONS)[number];

export interface SearchHistoryEntry {
  readonly recordedAt: string;
  readonly conditions: SearchConditions;
  readonly mode: CollectionMode;
  readonly maxItems: number | null;
  readonly stopReason: StopReason;
  readonly itemCount: number;
}

export interface AppState {
  readonly schemaVersion: typeof SCHEMA_VERSION;
  /** キーは `model:{civitaiModelId}`。 */
  readonly items: Readonly<Record<string, ItemRecord>>;
  /** キーは docId。 */
  readonly documents: Readonly<Record<string, DocumentRecord>>;
  /** キーは `model:{civitaiModelId}` または `doc:{docId}`。 */
  readonly notes: Readonly<Record<string, NoteRecord>>;
  /** 新しい順。 */
  readonly searchHistory: readonly SearchHistoryEntry[];
}

export const INITIAL_STATE: AppState = {
  schemaVersion: SCHEMA_VERSION,
  items: {},
  documents: {},
  notes: {},
  searchHistory: [],
};

/** イベントの payload（CWF-DS-001 §2.2）。 */
export type AppEvent =
  | {
      readonly type: "collection.itemsUpserted";
      readonly v: 1;
      readonly fetchedAt: string;
      readonly items: readonly ItemPayload[];
    }
  | {
      readonly type: "collection.workflowsAttached";
      readonly v: 1;
      readonly attachedAt: string;
      readonly documents: readonly DocumentPayload[];
    }
  | {
      readonly type: "note.favoriteSet";
      readonly v: 1;
      readonly targetKey: string;
      readonly favorite: boolean;
      readonly updatedAt: string;
    }
  | {
      readonly type: "note.memoSet";
      readonly v: 1;
      readonly targetKey: string;
      readonly memo: string;
      readonly updatedAt: string;
    }
  | ({ readonly type: "searchHistory.recorded"; readonly v: 1 } & SearchHistoryEntry)
  | {
      readonly type: "state.imported";
      readonly v: 1;
      readonly importedAt: string;
      readonly state: AppState;
    };

export type AppEventType = AppEvent["type"];

export function itemKeyOf(civitaiModelId: number): string {
  return `model:${civitaiModelId}`;
}

export function docTargetKeyOf(docId: string): string {
  return `doc:${docId}`;
}

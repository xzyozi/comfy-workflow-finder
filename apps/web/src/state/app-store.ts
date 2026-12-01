// 状態変更の窓口（CWF-DD-001 F-W03）。状態の変更は DomainStore.apply を通すここだけで行う（CN-03）。
// 同期処理（SyncEngine、@csu/transport-http、apps/web/src/sync）を参照しない（NFR-08）。
import type { DomainStore, EventPayload } from "@csu/core";
import { type WorkflowItem, extractDependencies } from "@cwf/shared";
import { LIMITS, isAppState, parseAppEvent } from "./schema.js";
import {
  type AppEventType,
  type AppState,
  type ItemPayload,
  type NewDocument,
  PAYLOAD_VERSION,
  type SearchHistoryEntry,
} from "./types.js";

/** payload が CWF-DS-001 のスキーマに合わない。追記していない。 */
export class InvalidPayloadError extends Error {
  readonly eventType: AppEventType;

  constructor(eventType: AppEventType) {
    super(`イベントの内容が正しくありません: ${eventType}`);
    this.name = "InvalidPayloadError";
    this.eventType = eventType;
  }
}

export interface AppStoreOptions {
  readonly newEventId?: () => string;
  readonly now?: () => string;
}

/** IF-001 の項目を、保存できる形に整える（長すぎる値は切り詰め、空のタグは除く）。 */
export function toItemPayload(item: WorkflowItem): ItemPayload {
  const baseModels = [
    ...new Set(item.versions.map((version) => version.baseModel).filter((model): model is string => model !== null)),
  ];
  return {
    ...item,
    name: item.name.slice(0, LIMITS.nameChars),
    creatorUsername: item.creatorUsername?.slice(0, LIMITS.creatorChars) ?? null,
    descriptionHtml: item.descriptionHtml?.slice(0, LIMITS.descriptionChars) ?? null,
    tags: item.tags.filter((tag) => tag !== "").map((tag) => tag.slice(0, LIMITS.tagChars)),
    baseModels,
  };
}

function chunk<T>(values: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

export class AppStore {
  readonly #domain: DomainStore<AppState>;
  readonly #newEventId: () => string;
  readonly #now: () => string;

  constructor(domain: DomainStore<AppState>, options: AppStoreOptions = {}) {
    this.#domain = domain;
    this.#newEventId = options.newEventId ?? (() => crypto.randomUUID());
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  get state(): AppState {
    return this.#domain.state;
  }

  /** React の useSyncExternalStore にそのまま渡せる。 */
  readonly subscribe = (listener: () => void): (() => void) => this.#domain.subscribe(listener);

  readonly getSnapshot = (): AppState => this.#domain.getSnapshot();

  /** 全件取得の1ページ分を保存する。空なら何もしない。 */
  async upsertItems(items: readonly WorkflowItem[]): Promise<AppState> {
    if (items.length === 0) {
      return this.state;
    }
    let state = this.state;
    for (const part of chunk(items.map(toItemPayload), LIMITS.itemsPerEvent)) {
      state = await this.#apply({ type: "collection.itemsUpserted", fetchedAt: this.#now(), items: part });
    }
    return state;
  }

  /** ワークフロー文書を追加する。依存関係はここで計算し、Reducer では計算しない。 */
  async attachWorkflows(documents: readonly NewDocument[]): Promise<AppState> {
    if (documents.length === 0) {
      return this.state;
    }
    const payloads = documents.map((document) => ({
      ...document,
      dependencies: extractDependencies({ apiPrompt: document.apiPrompt, uiWorkflow: document.uiWorkflow }),
    }));
    let state = this.state;
    for (const part of chunk(payloads, LIMITS.documentsPerEvent)) {
      state = await this.#apply({ type: "collection.workflowsAttached", attachedAt: this.#now(), documents: part });
    }
    return state;
  }

  setFavorite(targetKey: string, favorite: boolean): Promise<AppState> {
    return this.#apply({ type: "note.favoriteSet", targetKey, favorite, updatedAt: this.#now() });
  }

  /** 空文字列はメモの削除。 */
  setMemo(targetKey: string, memo: string): Promise<AppState> {
    return this.#apply({ type: "note.memoSet", targetKey, memo, updatedAt: this.#now() });
  }

  recordSearch(entry: Omit<SearchHistoryEntry, "recordedAt">): Promise<AppState> {
    return this.#apply({ type: "searchHistory.recorded", ...entry, recordedAt: this.#now() });
  }

  /** 状態を置き換える（書き出しファイルの読み込み）。 */
  importState(state: AppState): Promise<AppState> {
    if (!isAppState(state)) {
      return Promise.reject(new InvalidPayloadError("state.imported"));
    }
    return this.#apply({ type: "state.imported", importedAt: this.#now(), state });
  }

  /**
   * payload を JSON で直列化してから検証し、追記する（NFR-08: payload は JSON として直列化できる）。
   * 検証に失敗したら追記しない。
   */
  async #apply(body: { readonly type: AppEventType } & Readonly<Record<string, unknown>>): Promise<AppState> {
    const payload: unknown = JSON.parse(JSON.stringify({ ...body, v: PAYLOAD_VERSION }));
    if (parseAppEvent(payload) === null) {
      throw new InvalidPayloadError(body.type);
    }
    return this.#domain.apply({ eventId: this.#newEventId(), payload: payload as EventPayload });
  }
}

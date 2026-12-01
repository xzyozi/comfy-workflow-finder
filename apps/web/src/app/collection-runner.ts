// 全件取得（CWF-DD-001 F-W01）。状態遷移は CWF-DD-001 §3.1〜3.2 に従う。
import type { WorkflowItem, WorkflowSearchQuery, WorkflowSearchResponse } from "@cwf/shared";
import { ApiClientError } from "../api/client.js";
import type { CollectionMode, SearchConditions, SearchHistoryEntry, StopReason } from "../state/types.js";

/** 1ページの件数（IF-001 の上限）。 */
const PAGE_LIMIT = 100;
/** 全件取得の上限件数の既定値と最大値（CWF-DD-001 §1.3）。 */
export const DEFAULT_MAX_ITEMS = 1_000;
export const MAX_MAX_ITEMS = 10_000;
/** 連続した空ページの上限（CWF-DD-001 §1.3）。 */
export const EMPTY_PAGES_LIMIT = 20;

export interface WorkflowSearchApi {
  searchWorkflows(query: WorkflowSearchQuery, signal?: AbortSignal): Promise<WorkflowSearchResponse>;
}

export interface CollectionStore {
  upsertItems(items: readonly WorkflowItem[]): Promise<unknown>;
  recordSearch(entry: Omit<SearchHistoryEntry, "recordedAt">): Promise<unknown>;
}

export interface CollectionRequest {
  readonly conditions: SearchConditions;
  readonly mode: CollectionMode;
  /** mode が all のときだけ使う。1〜10,000。 */
  readonly maxItems?: number;
}

export type RunnerState = "Idle" | "Fetching" | "Saving" | "Finished" | "Failed" | "Cancelled";

export interface CollectionError {
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
}

export interface CollectionResult {
  readonly stopReason: StopReason;
  /** COMPLETED 以外なら true（途中で止めたことを示す、#8）。 */
  readonly truncated: boolean;
  readonly itemCount: number;
  readonly pageCount: number;
  readonly error: CollectionError | null;
}

export interface CollectionProgress {
  readonly state: RunnerState;
  readonly itemCount: number;
  readonly pageCount: number;
}

/** 実行中の全件取得があるのに開始しようとした。 */
export class CollectionBusyError extends Error {
  constructor() {
    super("全件取得を実行中です");
    this.name = "CollectionBusyError";
  }
}

const IDLE: CollectionProgress = { state: "Idle", itemCount: 0, pageCount: 0 };

function toCollectionError(error: unknown): CollectionError {
  if (error instanceof ApiClientError) {
    return { code: error.code, message: error.message, retryable: error.retryable };
  }
  return { code: "UNKNOWN_ERROR", message: "取得中にエラーが発生しました", retryable: true };
}

function storageError(): CollectionError {
  return { code: "STORAGE_ERROR", message: "収集結果を保存できませんでした", retryable: false };
}

export class CollectionRunner {
  readonly #api: WorkflowSearchApi;
  readonly #store: CollectionStore;
  readonly #emptyPagesLimit: number;
  readonly #listeners = new Set<() => void>();
  #progress: CollectionProgress = IDLE;
  #controller: AbortController | null = null;

  constructor(api: WorkflowSearchApi, store: CollectionStore, options: { readonly emptyPagesLimit?: number } = {}) {
    this.#api = api;
    this.#store = store;
    this.#emptyPagesLimit = options.emptyPagesLimit ?? EMPTY_PAGES_LIMIT;
  }

  /** React の useSyncExternalStore にそのまま渡せる。 */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): CollectionProgress => this.#progress;

  get running(): boolean {
    return this.#progress.state !== "Idle";
  }

  /** 実行中の要求を中断する。Idle のときは何もしない。 */
  cancel(): void {
    this.#controller?.abort();
  }

  async start(request: CollectionRequest): Promise<CollectionResult> {
    if (this.running) {
      throw new CollectionBusyError();
    }
    const maxItems =
      request.mode === "all"
        ? Math.min(Math.max(Math.trunc(request.maxItems ?? DEFAULT_MAX_ITEMS), 1), MAX_MAX_ITEMS)
        : Number.POSITIVE_INFINITY;
    const controller = new AbortController();
    this.#controller = controller;

    const seenIds = new Set<number>();
    const seenCursors = new Set<string>();
    let cursor: string | undefined;
    let itemCount = 0;
    let pageCount = 0;
    let emptyPages = 0;
    let stopReason: StopReason = "ERROR";
    let error: CollectionError | null = null;

    this.#setProgress({ state: "Fetching", itemCount, pageCount });
    for (;;) {
      let page: WorkflowSearchResponse;
      try {
        page = await this.#api.searchWorkflows(
          { ...request.conditions, cursor, limit: PAGE_LIMIT },
          controller.signal,
        );
      } catch (caught) {
        if (controller.signal.aborted) {
          stopReason = "CANCELLED";
        } else {
          stopReason = "ERROR";
          error = toCollectionError(caught);
        }
        break;
      }
      if (controller.signal.aborted) {
        stopReason = "CANCELLED";
        break;
      }

      pageCount += 1;
      this.#setProgress({ state: "Saving", itemCount, pageCount });
      const fresh: WorkflowItem[] = [];
      for (const item of page.items) {
        if (itemCount + fresh.length >= maxItems) {
          break;
        }
        if (!seenIds.has(item.civitaiModelId)) {
          seenIds.add(item.civitaiModelId);
          fresh.push(item);
        }
      }
      if (fresh.length > 0) {
        try {
          await this.#store.upsertItems(fresh);
        } catch {
          stopReason = "ERROR";
          error = storageError();
          break;
        }
        itemCount += fresh.length;
      }
      emptyPages = page.items.length === 0 ? emptyPages + 1 : 0;

      // `items` が空でも `nextCursor` があれば続ける（#8）。
      if (request.mode === "onePage" || page.nextCursor === null) {
        stopReason = "COMPLETED";
        break;
      }
      if (itemCount >= maxItems) {
        stopReason = "MAX_ITEMS_REACHED";
        break;
      }
      if (emptyPages >= this.#emptyPagesLimit) {
        stopReason = "EMPTY_PAGES_LIMIT";
        break;
      }
      if (seenCursors.has(page.nextCursor)) {
        stopReason = "CURSOR_LOOP";
        break;
      }
      if (controller.signal.aborted) {
        stopReason = "CANCELLED";
        break;
      }
      seenCursors.add(page.nextCursor);
      cursor = page.nextCursor;
      this.#setProgress({ state: "Fetching", itemCount, pageCount });
    }

    const finalState: RunnerState =
      stopReason === "CANCELLED" ? "Cancelled" : stopReason === "ERROR" ? "Failed" : "Finished";
    this.#setProgress({ state: finalState, itemCount, pageCount });

    // 終了理由と件数を記録する。記録に失敗しても、取得済みのページは保存されている。
    await this.#store
      .recordSearch({
        conditions: request.conditions,
        mode: request.mode,
        maxItems: request.mode === "all" ? maxItems : null,
        stopReason,
        itemCount,
      })
      .catch(() => undefined);

    this.#controller = null;
    this.#setProgress(IDLE);
    return { stopReason, truncated: stopReason !== "COMPLETED", itemCount, pageCount, error };
  }

  #setProgress(progress: CollectionProgress): void {
    this.#progress = progress;
    for (const listener of [...this.#listeners]) {
      listener();
    }
  }
}

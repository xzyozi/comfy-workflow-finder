import type { WorkflowSearchQuery, WorkflowSearchResponse } from "@cwf/shared";
import { describe, expect, it } from "vitest";
import { ApiClientError } from "../src/api/client.js";
import { CollectionBusyError, CollectionRunner, type WorkflowSearchApi } from "../src/app/collection-runner.js";
import { createTestStore, sampleItem } from "./fixtures.js";

type Page = WorkflowSearchResponse | Error;

/** cursor ごとに応答を返す模擬 API。キーは cursor（最初のページは空文字列）。 */
function fakeApi(pages: Readonly<Record<string, Page>>) {
  const queries: WorkflowSearchQuery[] = [];
  const api: WorkflowSearchApi = {
    async searchWorkflows(query) {
      queries.push(query);
      const page = pages[query.cursor ?? ""];
      if (page === undefined) {
        throw new Error(`想定外の cursor: ${query.cursor}`);
      }
      if (page instanceof Error) {
        throw page;
      }
      return page;
    },
  };
  return { api, queries };
}

function ids(from: number, to: number) {
  return Array.from({ length: to - from + 1 }, (_, index) => sampleItem(from + index));
}

describe("CollectionRunner", () => {
  // CWF-DD-001 TR-13
  it("3ページ以上に分かれる結果を重複なく全件取得し、件数が一致する", async () => {
    const { store } = createTestStore();
    const { api, queries } = fakeApi({
      "": { items: ids(1, 3), nextCursor: "c2" },
      c2: { items: [...ids(3, 5)], nextCursor: "c3" },
      c3: { items: ids(6, 7), nextCursor: null },
    });
    const runner = new CollectionRunner(api, store);

    const result = await runner.start({ conditions: { query: "upscale" }, mode: "all" });

    expect(result).toEqual({ stopReason: "COMPLETED", truncated: false, itemCount: 7, pageCount: 3, error: null });
    expect(Object.keys(store.state.items)).toHaveLength(7);
    expect(queries.map((query) => query.cursor)).toEqual([undefined, "c2", "c3"]);
    expect(queries[0]).toMatchObject({ query: "upscale", limit: 100 });
    expect(store.state.searchHistory[0]).toMatchObject({ stopReason: "COMPLETED", itemCount: 7, mode: "all", maxItems: 1_000 });
  });

  // CWF-DD-001 TR-14
  it("items が空で nextCursor がある応答では続け、nextCursor がない応答で終わる", async () => {
    const { store } = createTestStore();
    const { api } = fakeApi({
      "": { items: [], nextCursor: "c2" },
      c2: { items: [], nextCursor: "c3" },
      c3: { items: ids(1, 2), nextCursor: null },
    });

    const result = await new CollectionRunner(api, store).start({ conditions: {}, mode: "all" });

    expect(result.stopReason).toBe("COMPLETED");
    expect(result.itemCount).toBe(2);
    expect(result.pageCount).toBe(3);
  });

  // CWF-DD-001 TR-15
  it("maxItems で止め、truncated を true にする", async () => {
    const { store } = createTestStore();
    const { api } = fakeApi({
      "": { items: ids(1, 3), nextCursor: "c2" },
      c2: { items: ids(4, 6), nextCursor: "c3" },
    });

    const result = await new CollectionRunner(api, store).start({ conditions: {}, mode: "all", maxItems: 5 });

    expect(result).toMatchObject({ stopReason: "MAX_ITEMS_REACHED", truncated: true, itemCount: 5 });
    expect(Object.keys(store.state.items).sort()).toEqual(["model:1", "model:2", "model:3", "model:4", "model:5"]);
  });

  it("取得エラーで止まっても、それまでのページは保存されている", async () => {
    const { store } = createTestStore();
    const { api } = fakeApi({
      "": { items: ids(1, 2), nextCursor: "c2" },
      c2: new ApiClientError("UPSTREAM_RATE_LIMITED", "流量制限", { status: 503, retryable: true }),
    });

    const result = await new CollectionRunner(api, store).start({ conditions: {}, mode: "all" });

    expect(result).toMatchObject({
      stopReason: "ERROR",
      truncated: true,
      itemCount: 2,
      error: { code: "UPSTREAM_RATE_LIMITED", message: "流量制限", retryable: true },
    });
    expect(Object.keys(store.state.items)).toHaveLength(2);
    expect(store.state.searchHistory[0]?.stopReason).toBe("ERROR");
  });

  it("中止すると Cancelled で止まり、それまでのページは保存されている", async () => {
    const { store } = createTestStore();
    let runner: CollectionRunner | null = null;
    const api: WorkflowSearchApi = {
      async searchWorkflows(query, signal) {
        if (query.cursor === undefined) {
          return { items: ids(1, 2), nextCursor: "c2" };
        }
        runner?.cancel();
        if (signal?.aborted === true) {
          throw new DOMException("aborted", "AbortError");
        }
        return { items: ids(3, 4), nextCursor: null };
      },
    };
    runner = new CollectionRunner(api, store);

    const result = await runner.start({ conditions: {}, mode: "all" });

    expect(result).toMatchObject({ stopReason: "CANCELLED", truncated: true, itemCount: 2, error: null });
    expect(runner.running).toBe(false);
  });

  it("保存に失敗したら ERROR で止める", async () => {
    const { api } = fakeApi({ "": { items: ids(1, 2), nextCursor: "c2" } });
    const store = {
      upsertItems: () => Promise.reject(new Error("QuotaExceededError")),
      recordSearch: () => Promise.resolve(),
    };

    const result = await new CollectionRunner(api, store).start({ conditions: {}, mode: "all" });

    expect(result).toMatchObject({ stopReason: "ERROR", itemCount: 0, error: { code: "STORAGE_ERROR" } });
  });

  it("空ページの連続と、カーソルの重複で止める", async () => {
    const empty = fakeApi({ "": { items: [], nextCursor: "a" }, a: { items: [], nextCursor: "b" }, b: { items: [], nextCursor: "c" } });
    const emptyResult = await new CollectionRunner(empty.api, createTestStore().store, { emptyPagesLimit: 3 }).start({
      conditions: {},
      mode: "all",
    });
    expect(emptyResult.stopReason).toBe("EMPTY_PAGES_LIMIT");

    const loop = fakeApi({ "": { items: ids(1, 1), nextCursor: "a" }, a: { items: ids(2, 2), nextCursor: "a" } });
    const loopResult = await new CollectionRunner(loop.api, createTestStore().store).start({ conditions: {}, mode: "all" });
    expect(loopResult).toMatchObject({ stopReason: "CURSOR_LOOP", itemCount: 2 });
  });

  it("onePage は1ページだけ取得し、履歴の maxItems は null にする", async () => {
    const { store } = createTestStore();
    const { api, queries } = fakeApi({ "": { items: ids(1, 2), nextCursor: "c2" } });

    const result = await new CollectionRunner(api, store).start({ conditions: {}, mode: "onePage" });

    expect(result.stopReason).toBe("COMPLETED");
    expect(queries).toHaveLength(1);
    expect(store.state.searchHistory[0]?.maxItems).toBeNull();
  });

  it("実行中は開始を拒否する", async () => {
    const { store } = createTestStore();
    let release: (() => void) | null = null;
    const api: WorkflowSearchApi = {
      searchWorkflows: () =>
        new Promise((resolve) => {
          release = () => resolve({ items: [], nextCursor: null });
        }),
    };
    const runner = new CollectionRunner(api, store);

    const first = runner.start({ conditions: {}, mode: "onePage" });
    await expect(runner.start({ conditions: {}, mode: "onePage" })).rejects.toBeInstanceOf(CollectionBusyError);
    expect(runner.getSnapshot().state).toBe("Fetching");

    (release as (() => void) | null)?.();
    await first;
    expect(runner.getSnapshot().state).toBe("Idle");
  });
});

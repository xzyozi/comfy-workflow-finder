import type { StoredEvent } from "@csu/core";
import { describe, expect, it } from "vitest";
import { reduceAppState } from "../src/state/reducer.js";
import { INITIAL_STATE } from "../src/state/types.js";

function event(payload: Record<string, unknown>, localSeq = 1): StoredEvent {
  return {
    eventId: `e-${localSeq}`,
    roomId: "local",
    localSeq,
    createdAt: "2026-12-01T00:00:00.000Z",
    payload: payload as StoredEvent["payload"],
  };
}

const T = "2026-12-01T00:00:00.000Z";

describe("reduceAppState", () => {
  it("未知の種類、新しい版、形の合わないイベントは無視し、同じ参照を返す", () => {
    for (const payload of [
      { type: "unknown.event", v: 1 },
      { type: "note.favoriteSet", v: 2, targetKey: "model:1", favorite: true, updatedAt: T },
      { type: "note.favoriteSet", v: 1, targetKey: "model:1", favorite: "yes", updatedAt: T },
      { type: "collection.itemsUpserted", v: 1, fetchedAt: T, items: [{ civitaiModelId: 1 }] },
    ]) {
      expect(reduceAppState(INITIAL_STATE, event(payload))).toBe(INITIAL_STATE);
    }
  });

  it("検索履歴を新しい順に並べ、100件を超えた古いものを捨てる", () => {
    let state = INITIAL_STATE;
    for (let index = 0; index < 105; index += 1) {
      state = reduceAppState(
        state,
        event(
          {
            type: "searchHistory.recorded",
            v: 1,
            recordedAt: T,
            conditions: {},
            mode: "onePage",
            maxItems: null,
            stopReason: "COMPLETED",
            itemCount: index,
          },
          index + 1,
        ),
      );
    }

    expect(state.searchHistory).toHaveLength(100);
    expect(state.searchHistory[0]).toEqual({
      recordedAt: T,
      conditions: {},
      mode: "onePage",
      maxItems: null,
      stopReason: "COMPLETED",
      itemCount: 104,
    });
    expect(state.searchHistory[99]?.itemCount).toBe(5);
  });

  it("mode が all なのに maxItems がない履歴は無視する", () => {
    const payload = {
      type: "searchHistory.recorded",
      v: 1,
      recordedAt: T,
      conditions: {},
      mode: "all",
      maxItems: null,
      stopReason: "COMPLETED",
      itemCount: 0,
    };
    expect(reduceAppState(INITIAL_STATE, event(payload))).toBe(INITIAL_STATE);
  });

  it("検証に通らない状態の読み込みは無視する", () => {
    const payload = { type: "state.imported", v: 1, importedAt: T, state: { schemaVersion: 2 } };
    expect(reduceAppState(INITIAL_STATE, event(payload))).toBe(INITIAL_STATE);
  });
});

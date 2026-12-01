import { DomainStore } from "@csu/core";
import { describe, expect, it } from "vitest";
import { InvalidPayloadError, toItemPayload } from "../src/state/app-store.js";
import { reduceAppState } from "../src/state/reducer.js";
import { type AppState, INITIAL_STATE } from "../src/state/types.js";
import { API_PROMPT, UI_WORKFLOW, createTestStore, sampleItem } from "./fixtures.js";

async function populate(store: ReturnType<typeof createTestStore>["store"]): Promise<void> {
  await store.upsertItems([sampleItem(1), sampleItem(2)]);
  await store.attachWorkflows([
    {
      docId: "archive:10:100:workflows/ui.json",
      itemKey: "model:1",
      source: { kind: "archive", modelVersionId: 10, fileId: 100, entryPath: "workflows/ui.json" },
      apiPrompt: null,
      uiWorkflow: UI_WORKFLOW,
    },
    {
      docId: "image:55",
      itemKey: null,
      source: { kind: "image", civitaiImageId: 55, imageUrl: "https://image.example/55.png", modelVersionId: null },
      apiPrompt: API_PROMPT,
      uiWorkflow: null,
    },
  ]);
  await store.setFavorite("model:1", true);
  await store.setMemo("doc:image:55", "あとで試す");
  await store.recordSearch({
    conditions: { query: "upscale", baseModels: ["SDXL 1.0"] },
    mode: "all",
    maxItems: 1_000,
    stopReason: "COMPLETED",
    itemCount: 2,
  });
}

describe("AppStore", () => {
  it("各操作をイベントとして追記し、状態に反映する", async () => {
    const { store, storage } = createTestStore();
    await populate(store);

    const state = store.state;
    expect(Object.keys(state.items).sort()).toEqual(["model:1", "model:2"]);
    expect(state.items["model:1"]).toMatchObject({ name: "Workflow 1", baseModels: ["SDXL 1.0"] });
    expect(state.documents["archive:10:100:workflows/ui.json"]?.dependencies.packs).toEqual(["sample-upscale-pack"]);
    expect(state.documents["image:55"]?.dependencies.nodes).toEqual([
      { classType: "KSampler", packId: null, category: "unknown", count: 1 },
    ]);
    expect(state.notes["model:1"]).toMatchObject({ favorite: true, memo: "" });
    expect(state.notes["doc:image:55"]).toMatchObject({ favorite: false, memo: "あとで試す" });
    expect(state.searchHistory).toHaveLength(1);
    // 追加（1）・ワークフローの追加（1）・お気に入り・メモ・検索履歴
    expect(await storage.readAll("local")).toHaveLength(5);
  });

  // CWF-DD-001 TR-18
  it("イベントの payload を JSON で直列化・復元しても、Reducer の結果が同じになる", async () => {
    const { store, storage } = createTestStore();
    await populate(store);

    const events = await storage.readAll("local");
    const roundTripped = JSON.parse(JSON.stringify(events)) as typeof events;

    expect(roundTripped.reduce(reduceAppState, INITIAL_STATE)).toEqual(store.state);
  });

  // CWF-DD-001 TR-19
  it("同じ保存領域から復元した状態が、復元前と同じになる", async () => {
    const first = createTestStore();
    await populate(first.store);

    const restored = new DomainStore<AppState>(first.storage, "local", reduceAppState, INITIAL_STATE);
    await restored.restore();

    expect(restored.state).toEqual(first.store.state);
  });

  it("同じページを2回追記しても状態は同じ（fetchedAt 以外）", async () => {
    const { store } = createTestStore();
    await store.upsertItems([sampleItem(1)]);
    const once = store.state.items["model:1"];
    await store.upsertItems([sampleItem(1)]);

    expect(Object.keys(store.state.items)).toEqual(["model:1"]);
    expect({ ...store.state.items["model:1"], fetchedAt: "" }).toEqual({ ...once, fetchedAt: "" });
  });

  it("お気に入りを外し、メモも空になったものは残さない", async () => {
    const { store } = createTestStore();
    await store.setFavorite("model:3", true);
    await store.setFavorite("model:3", false);

    expect(store.state.notes).toEqual({});
  });

  it("スキーマに合わない payload は追記せずにエラーを返す", async () => {
    const { store, storage } = createTestStore();

    await expect(store.setMemo("model:1", "x".repeat(10_001))).rejects.toBeInstanceOf(InvalidPayloadError);
    await expect(store.setFavorite("not-a-key", true)).rejects.toBeInstanceOf(InvalidPayloadError);
    await expect(
      store.attachWorkflows([
        {
          docId: "image:1",
          itemKey: null,
          source: { kind: "image", civitaiImageId: 2, imageUrl: null, modelVersionId: null },
          apiPrompt: API_PROMPT,
          uiWorkflow: null,
        },
      ]),
    ).rejects.toBeInstanceOf(InvalidPayloadError);

    expect(await storage.readAll("local")).toHaveLength(0);
    expect(store.state).toEqual(INITIAL_STATE);
  });

  it("100件を超えるページは100件ずつに分けて追記する", async () => {
    const { store, storage } = createTestStore();
    await store.upsertItems(Array.from({ length: 150 }, (_, index) => sampleItem(index + 1)));

    expect(Object.keys(store.state.items)).toHaveLength(150);
    expect(await storage.readAll("local")).toHaveLength(2);
  });

  it("状態を置き換える", async () => {
    const source = createTestStore();
    await populate(source.store);
    const target = createTestStore();
    await target.store.upsertItems([sampleItem(9)]);

    await target.store.importState(source.store.state);

    expect(target.store.state).toEqual(source.store.state);
  });
});

describe("toItemPayload", () => {
  it("ベースモデルを重複なく集め、長すぎる値を切り詰め、空のタグを除く", () => {
    const payload = toItemPayload(
      sampleItem(1, {
        name: "n".repeat(600),
        tags: ["", "t".repeat(150)],
        versions: [
          { modelVersionId: 1, name: "a", baseModel: "Pony", files: [] },
          { modelVersionId: 2, name: "b", baseModel: "Pony", files: [] },
          { modelVersionId: 3, name: "c", baseModel: null, files: [] },
        ],
      }),
    );

    expect(payload.name).toHaveLength(500);
    expect(payload.tags).toEqual(["t".repeat(100)]);
    expect(payload.baseModels).toEqual(["Pony"]);
  });
});

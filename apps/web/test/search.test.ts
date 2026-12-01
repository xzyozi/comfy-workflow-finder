import { describe, expect, it } from "vitest";
import { CollectionSearcher, buildSearchIndex } from "../src/app/search.js";
import { API_PROMPT, UI_WORKFLOW, createTestStore, sampleItem } from "./fixtures.js";

async function populatedStore() {
  const { store } = createTestStore();
  await store.upsertItems([
    sampleItem(1, { name: "Ｕｐｓｃａｌｅ Workflow", tags: ["video"] }),
    sampleItem(2, { name: "Portrait", descriptionHtml: "<b>face</b> <i>detail</i>" }),
    sampleItem(3, {
      name: "Pony set",
      versions: [{ modelVersionId: 30, name: "v1", baseModel: "Pony", files: [] }],
    }),
  ]);
  await store.attachWorkflows([
    {
      docId: "archive:10:100:ui.json",
      itemKey: "model:1",
      source: { kind: "archive", modelVersionId: 10, fileId: 100, entryPath: "ui.json" },
      apiPrompt: null,
      uiWorkflow: UI_WORKFLOW,
    },
    {
      docId: "image:77",
      itemKey: null,
      source: { kind: "image", civitaiImageId: 77, imageUrl: null, modelVersionId: null },
      apiPrompt: API_PROMPT,
      uiWorkflow: null,
    },
  ]);
  await store.setFavorite("model:2", true);
  return store;
}

describe("CollectionSearcher", () => {
  it("キーワードを NFKC 正規化と小文字化してから、すべての語を含むものを返す", async () => {
    const store = await populatedStore();
    const searcher = new CollectionSearcher();

    expect(searcher.search(store.state, { keywords: "upscale" }).map((unit) => unit.key)).toEqual(["model:1"]);
    expect(searcher.search(store.state, { keywords: "UPSCALE video" }).map((unit) => unit.key)).toEqual(["model:1"]);
    expect(searcher.search(store.state, { keywords: "upscale portrait" })).toEqual([]);
  });

  it("説明文のタグを除いた文字列と、依存関係（ノード・パック・モデル）で検索できる", async () => {
    const store = await populatedStore();
    const searcher = new CollectionSearcher();

    expect(searcher.search(store.state, { keywords: "face detail" }).map((unit) => unit.key)).toEqual(["model:2"]);
    expect(searcher.search(store.state, { keywords: "<b>" })).toEqual([]);
    expect(searcher.search(store.state, { keywords: "sample-upscale-pack" }).map((unit) => unit.key)).toEqual([
      "model:1",
    ]);
    expect(searcher.search(store.state, { keywords: "base.safetensors" }).map((unit) => unit.key)).toEqual([
      "model:1",
    ]);
    expect(searcher.search(store.state, { keywords: "ksampler" }).map((unit) => unit.key)).toEqual([
      "doc:image:77",
    ]);
  });

  it("カスタムノードパック・ベースモデル・お気に入りで絞り込む", async () => {
    const store = await populatedStore();
    const searcher = new CollectionSearcher();

    expect(searcher.search(store.state, { packIds: ["sample-upscale-pack"] }).map((unit) => unit.key)).toEqual([
      "model:1",
    ]);
    expect(searcher.search(store.state, { baseModel: "Pony" }).map((unit) => unit.key)).toEqual(["model:3"]);
    expect(searcher.search(store.state, { favoritesOnly: true }).map((unit) => unit.key)).toEqual(["model:2"]);
  });

  it("モデルに紐づかない文書を別の検索単位にし、ダウンロード数の降順に並べる", async () => {
    const store = await populatedStore();
    const units = new CollectionSearcher().search(store.state);

    expect(units.map((unit) => unit.key)).toEqual(["model:3", "model:2", "model:1", "doc:image:77"]);
    expect(units.find((unit) => unit.key === "model:1")?.documents).toHaveLength(1);
  });

  it("items と documents が同じなら索引を作り直さず、お気に入りの変更はすぐに反映する", async () => {
    const store = await populatedStore();
    const searcher = new CollectionSearcher();
    searcher.search(store.state, { favoritesOnly: true });

    await store.setFavorite("model:3", true);

    expect(searcher.search(store.state, { favoritesOnly: true }).map((unit) => unit.key)).toEqual([
      "model:3",
      "model:2",
    ]);
  });

  it("索引は検索単位ごとに1つ", async () => {
    const store = await populatedStore();
    expect(buildSearchIndex(store.state)).toHaveLength(4);
  });

  it("includeNsfw が false のときは nsfw: true の項目を除外する", async () => {
    const { store } = createTestStore();
    await store.upsertItems([sampleItem(1, { nsfw: false }), sampleItem(2, { nsfw: true })]);
    const searcher = new CollectionSearcher();

    expect(searcher.search(store.state, { includeNsfw: false }).map((unit) => unit.key)).toEqual(["model:1"]);
    expect(searcher.search(store.state, { includeNsfw: true }).map((unit) => unit.key)).toEqual(["model:2", "model:1"]);
  });
});

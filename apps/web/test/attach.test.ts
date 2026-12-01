import { describe, expect, it } from "vitest";
import { type AttachApi, attachArchiveWorkflows, attachImageWorkflows } from "../src/app/attach.js";
import { API_PROMPT, UI_WORKFLOW, createTestStore, sampleItem } from "./fixtures.js";

const api: AttachApi = {
  async imageWorkflows() {
    return {
      counts: { fetched: 3, withMeta: 2, withComfy: 2, invalidComfy: 0 },
      workflows: [
        { civitaiImageId: 5, imageUrl: "https://image.example/5.png", civitaiModelVersionId: 10, apiPrompt: API_PROMPT, uiWorkflow: null },
        { civitaiImageId: 6, imageUrl: null, civitaiModelVersionId: 999, apiPrompt: null, uiWorkflow: UI_WORKFLOW },
      ],
      nextCursor: null,
    };
  },
  async inspectArchive() {
    return {
      archiveSizeBytes: 100,
      entries: [{ path: "ui.json", sizeBytes: 10 }],
      rejectedEntries: [{ path: "../evil.json", reason: "PATH_TRAVERSAL" }],
      workflows: [{ entryPath: "ui.json", apiPrompt: null, uiWorkflow: UI_WORKFLOW }],
      invalidJsonCount: 1,
    };
  },
};

describe("ワークフローの追加", () => {
  it("画像のワークフローを、モデルバージョンが一致するモデルに紐づける", async () => {
    const { store } = createTestStore();
    await store.upsertItems([sampleItem(1)]);

    const result = await attachImageWorkflows(api, store, { modelVersionId: 10, limit: 100 });

    expect(result.attachedCount).toBe(2);
    expect(store.state.documents["image:5"]?.itemKey).toBe("model:1");
    expect(store.state.documents["image:6"]?.itemKey).toBeNull();
  });

  it("zip のワークフローを、呼び出し元のモデルに紐づけて追加し、同じ取り出し元は上書きする", async () => {
    const { store } = createTestStore();
    await store.upsertItems([sampleItem(1)]);

    const target = { itemKey: "model:1", modelVersionId: 10, fileId: 100 };
    const first = await attachArchiveWorkflows(api, store, target);
    await attachArchiveWorkflows(api, store, target);

    expect(first.inspection.rejectedEntries).toHaveLength(1);
    expect(Object.keys(store.state.documents)).toEqual(["archive:10:100:ui.json"]);
    expect(store.state.documents["archive:10:100:ui.json"]?.source).toEqual({
      kind: "archive",
      modelVersionId: 10,
      fileId: 100,
      entryPath: "ui.json",
    });
  });
});

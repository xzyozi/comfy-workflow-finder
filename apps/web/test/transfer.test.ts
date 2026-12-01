import { describe, expect, it } from "vitest";
import { createExportFile, exportFileName, parseImportText, serializeExportFile } from "../src/app/transfer.js";
import { UI_WORKFLOW, createTestStore, sampleItem } from "./fixtures.js";

describe("書き出しと読み込み", () => {
  // CWF-DD-001 TR-20
  it("書き出したファイルを読み込むと、同じ状態になる", async () => {
    const source = createTestStore();
    await source.store.upsertItems([sampleItem(1), sampleItem(2)]);
    await source.store.attachWorkflows([
      {
        docId: "archive:10:100:ui.json",
        itemKey: "model:1",
        source: { kind: "archive", modelVersionId: 10, fileId: 100, entryPath: "ui.json" },
        apiPrompt: null,
        uiWorkflow: UI_WORKFLOW,
      },
    ]);
    await source.store.setMemo("model:2", "メモ");

    const text = serializeExportFile(
      createExportFile(source.store.state, { now: new Date("2026-12-01T01:02:03Z"), appVersion: "0.1.0" }),
    );
    const parsed = parseImportText(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }

    const target = createTestStore();
    await target.store.upsertItems([sampleItem(9)]);
    await target.store.importState(parsed.state);

    expect(target.store.state).toEqual(source.store.state);
    expect(text.endsWith("}\n")).toBe(true);
  });

  it("不正なファイルは理由を返し、状態を変えない", () => {
    const valid = JSON.parse(
      serializeExportFile(
        createExportFile(createTestStore().store.state, { now: new Date("2026-12-01T00:00:00Z"), appVersion: "0.1.0" }),
      ),
    ) as Record<string, unknown>;

    const cases: string[] = [
      "{broken",
      "[]",
      JSON.stringify({ ...valid, format: "other" }),
      JSON.stringify({ ...valid, formatVersion: 2 }),
      JSON.stringify({ ...valid, formatVersion: 0 }),
      JSON.stringify({ ...valid, state: { schemaVersion: 1 } }),
      JSON.stringify({ ...valid, state: { ...(valid.state as object), items: { "model:1": { civitaiModelId: 2 } } } }),
    ];
    for (const text of cases) {
      const result = parseImportText(text);
      expect(result.ok, text).toBe(false);
    }
    expect(parseImportText(JSON.stringify(valid)).ok).toBe(true);
  });

  it("ファイル名は UTC の日時を使う", () => {
    expect(exportFileName(new Date("2026-12-01T01:02:03Z"))).toBe("comfy-workflow-finder-20261201-010203.json");
  });
});

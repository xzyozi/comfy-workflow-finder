// テスト用データは Civitai の応答の形だけを真似た自作のもの（NFR-04）。
import { describe, expect, it } from "vitest";
import { normalizeImagesResponse, normalizeModelsResponse } from "../src/civitai/normalize.js";
import { ApiError } from "../src/errors.js";

const UI_WORKFLOW = { nodes: [], links: [] };
const API_PROMPT = { "1": { class_type: "KSampler", inputs: {} } };

function sampleModel(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 101,
    name: "Sample Workflow",
    description: "<p>sample</p>",
    type: "Workflows",
    tags: ["upscale", { name: "video" }, ""],
    creator: { username: "sample-user" },
    stats: { downloadCount: 12, thumbsUpCount: 3.7 },
    allowCommercialUse: "Image",
    allowDerivatives: true,
    modelVersions: [
      {
        id: 201,
        name: "v1",
        baseModel: "SDXL 1.0",
        files: [
          { id: 301, name: "workflow.ZIP", sizeKB: 1.5 },
          { id: 302, name: "notes.json" },
          { name: "missing-id.json" },
        ],
        images: [{ url: "http://insecure.example/a.png" }, { url: "https://image.example/b.png" }],
      },
    ],
    ...overrides,
  };
}

describe("normalizeModelsResponse", () => {
  it("IF-001 の形へ正規化する", () => {
    const result = normalizeModelsResponse({
      items: [sampleModel()],
      metadata: { nextCursor: "cursor-2" },
    });

    expect(result).toEqual({
      items: [
        {
          civitaiModelId: 101,
          name: "Sample Workflow",
          creatorUsername: "sample-user",
          descriptionHtml: "<p>sample</p>",
          tags: ["upscale", "video"],
          stats: { downloadCount: 12, thumbsUpCount: 3 },
          thumbnailUrl: "https://image.example/b.png",
          license: { allowCommercialUse: ["Image"], allowDerivatives: true },
          pageUrl: "https://civitai.com/models/101",
          versions: [
            {
              modelVersionId: 201,
              name: "v1",
              baseModel: "SDXL 1.0",
              files: [
                { fileId: 301, name: "workflow.ZIP", sizeBytes: 1536, isZip: true },
                { fileId: 302, name: "notes.json", sizeBytes: null, isZip: false },
              ],
            },
          ],
        },
      ],
      nextCursor: "cursor-2",
    });
  });

  // CWF-IF-001 TR-IF-02
  it("items が空で nextCursor がある応答を、そのまま返す", () => {
    expect(normalizeModelsResponse({ items: [], metadata: { nextCursor: "next" } })).toEqual({
      items: [],
      nextCursor: "next",
    });
  });

  it("nextCursor が数値なら文字列にし、なければ null にする", () => {
    expect(normalizeModelsResponse({ items: [], metadata: { nextCursor: 42 } }).nextCursor).toBe("42");
    expect(normalizeModelsResponse({ items: [] }).nextCursor).toBeNull();
  });

  it("必須項目が欠けた要素を捨て、欠けた任意項目を既定値にする", () => {
    const result = normalizeModelsResponse({
      items: [
        { name: "no id" },
        { id: 5 },
        "not an object",
        { id: 6, name: "minimal", allowCommercialUse: ["Rent", 1, "Sell"] },
      ],
    });

    expect(result.items).toEqual([
      {
        civitaiModelId: 6,
        name: "minimal",
        creatorUsername: null,
        descriptionHtml: null,
        tags: [],
        stats: { downloadCount: 0, thumbsUpCount: 0 },
        thumbnailUrl: null,
        license: { allowCommercialUse: ["Rent", "Sell"], allowDerivatives: null },
        pageUrl: "https://civitai.com/models/6",
        versions: [],
      },
    ]);
  });

  it("説明文 HTML を 50,000 文字で切り詰める", () => {
    const result = normalizeModelsResponse({ items: [sampleModel({ description: "a".repeat(50_010) })] });
    expect(result.items[0]?.descriptionHtml).toHaveLength(50_000);
  });

  it("Civitai の nsfw フラグをそのまま保持する", () => {
    const result = normalizeModelsResponse({
      items: [sampleModel({ id: 1, nsfw: true }), sampleModel({ id: 2, nsfw: false })],
    });
    expect(result.items.map((item) => item.nsfw)).toEqual([true, false]);
  });

  it("形が想定と異なる応答は UPSTREAM_ERROR にする", () => {
    for (const body of [null, [], { items: "x" }, "text"]) {
      expect(() => normalizeModelsResponse(body)).toThrow(ApiError);
    }
  });
});

describe("normalizeImagesResponse", () => {
  // CWF-IF-001 TR-IF-06
  it("壊れた meta.comfy を除外して数え、残りから取り出す", () => {
    const result = normalizeImagesResponse({
      items: [
        { id: 1, url: "https://image.example/1.png" },
        { id: 2, meta: { prompt: "text only" } },
        { id: 3, url: "https://image.example/3.png", modelVersionId: 201, meta: { comfy: JSON.stringify({ prompt: API_PROMPT }) } },
        { id: 4, meta: { comfy: "{broken" } },
        { id: 5, url: "http://insecure.example/5.png", modelVersionIds: [202], meta: { comfy: { workflow: UI_WORKFLOW } } },
        { id: 6, url: "https://image.example/6.png", meta: { id: 6, meta: { comfy: { workflow: UI_WORKFLOW } } } },
        { id: 7, url: "https://image.example/7.png", meta: { id: 7, meta: null } },
      ],
      metadata: { nextCursor: "img-2" },
    });

    expect(result.counts).toEqual({ fetched: 7, withMeta: 5, withComfy: 4, invalidComfy: 1 });
    expect(result.workflows).toEqual([
      {
        civitaiImageId: 3,
        imageUrl: "https://image.example/3.png",
        civitaiModelVersionId: 201,
        apiPrompt: API_PROMPT,
        uiWorkflow: null,
      },
      {
        civitaiImageId: 5,
        imageUrl: null,
        civitaiModelVersionId: 202,
        apiPrompt: null,
        uiWorkflow: UI_WORKFLOW,
      },
      {
        civitaiImageId: 6,
        imageUrl: "https://image.example/6.png",
        civitaiModelVersionId: null,
        apiPrompt: null,
        uiWorkflow: UI_WORKFLOW,
      },
    ]);
    expect(result.nextCursor).toBe("img-2");
  });
});

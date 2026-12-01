// E2E テスト用の自作データ（NFR-04）。Civitai の応答の形だけを真似る。

export const UI_WORKFLOW = {
  last_node_id: 2,
  nodes: [
    {
      id: 1,
      type: "CheckpointLoaderSimple",
      properties: { cnr_id: "comfy-core" },
      widgets_values: ["sample/base-model.safetensors"],
    },
    { id: 2, type: "SampleUpscaler", properties: { cnr_id: "sample-upscale-pack" } },
  ],
  links: [],
};

export const API_PROMPT = {
  1: { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: "sample/base-model.safetensors" } },
  2: { class_type: "SampleUpscaler", inputs: {} },
};

/** 説明文には、実行されてはならないスクリプトを含める（CWF-DD-001 TR-22）。 */
export const XSS_DESCRIPTION = [
  "<p>safe text</p>",
  '<script>window.__xss = "script"</script>',
  "<img src=\"x\" onerror=\"window.__xss = 'img'\">",
  "<a href=\"javascript:window.__xss='link'\" onclick=\"window.__xss='click'\">bad link</a>",
  '<a href="https://example.com/docs">docs</a>',
].join("");

function model(id, name, description, nsfw = false) {
  return {
    id,
    name,
    description,
    nsfw,
    type: "Workflows",
    tags: ["sample"],
    creator: { username: "sample-user" },
    stats: { downloadCount: 1000 - id, thumbsUpCount: 1 },
    allowCommercialUse: ["Image"],
    allowDerivatives: true,
    modelVersions: [
      {
        id: id * 10,
        name: "v1",
        baseModel: "SDXL 1.0",
        files: [{ id: id * 100, name: "workflow.json", sizeKB: 2 }],
        images: [],
      },
    ],
  };
}

/** cursor ごとのページ。最初のページは cursor なし。 */
export const MODEL_PAGES = {
  "": { items: [model(1, "Sample Workflow One", XSS_DESCRIPTION), model(2, "Sample Workflow Two", "<p>two</p>")], metadata: { nextCursor: "page-2" } },
  "page-2": { items: [], metadata: { nextCursor: "page-3" } },
  "page-3": { items: [model(3, "Sample Workflow Three", "<p>three</p>")], metadata: {} },
};

export const NSFW_EXTRA_ITEM = model(4, "Sample Workflow NSFW", "<p>nsfw</p>", true);

export function imagesFor(modelVersionId) {
  return {
    items: [
      { id: 9_000 + modelVersionId, url: null, modelVersionId, meta: { comfy: JSON.stringify({ workflow: UI_WORKFLOW, prompt: API_PROMPT }) } },
      { id: 9_500 + modelVersionId, url: null, modelVersionId, meta: { prompt: "no comfy" } },
      { id: 9_800 + modelVersionId, url: null, modelVersionId, meta: { comfy: "{broken" } },
    ],
    metadata: {},
  };
}

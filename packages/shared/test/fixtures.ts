// テスト用の自作データ。Civitai から取得した実データは使わない（NFR-04）。
import type { JsonObject } from "../src/index.js";

/** 実行用形式（prompt）。 */
export const API_PROMPT: JsonObject = {
  "1": {
    class_type: "CheckpointLoaderSimple",
    inputs: { ckpt_name: "sample\\base-model.safetensors" },
  },
  "2": {
    class_type: "CLIPTextEncode",
    inputs: { text: "a sample prompt", clip: ["1", 1] },
  },
  "3": {
    class_type: "SampleCustomUpscaler",
    inputs: { image: ["2", 0], upscale_model: "upscale-x4.pth" },
  },
};

/** 画面用形式（workflow）。API_PROMPT と同じグラフを表す。 */
export const UI_WORKFLOW: JsonObject = {
  last_node_id: 3,
  nodes: [
    {
      id: 1,
      type: "CheckpointLoaderSimple",
      properties: {
        cnr_id: "comfy-core",
        models: [{ name: "sample/base-model.safetensors" }],
      },
      widgets_values: ["sample/base-model.safetensors"],
    },
    {
      id: 2,
      type: "CLIPTextEncode",
      properties: { cnr_id: "comfy-core" },
      widgets_values: ["a sample prompt"],
    },
    {
      id: 3,
      type: "SampleCustomUpscaler",
      properties: { cnr_id: "sample-upscale-pack" },
      widgets_values: { upscale_model: "upscale-x4.pth", scale: 4 },
    },
  ],
  links: [],
};

import { describe, expect, it } from "vitest";
import { type JsonObject, extractDependencies } from "../src/index.js";
import { API_PROMPT, UI_WORKFLOW } from "./fixtures.js";

describe("extractDependencies", () => {
  // CWF-DD-001 TR-04
  it("標準ノードとカスタムノードを区別し、識別子のないノードをパック不明として残す", () => {
    const uiWorkflow: JsonObject = {
      nodes: [
        { id: 1, type: "KSampler", properties: { cnr_id: "comfy-core" } },
        { id: 2, type: "PackedNode", properties: { cnr_id: "sample-pack" } },
        { id: 3, type: "AuxNode", properties: { aux_id: "someone/aux-pack" } },
        { id: 4, type: "MysteryNode", properties: {} },
        { id: 5, type: "MysteryNode" },
      ],
      links: [],
    };

    const result = extractDependencies({ apiPrompt: null, uiWorkflow });

    expect(result.nodes).toEqual([
      { classType: "AuxNode", packId: "someone/aux-pack", category: "custom", count: 1 },
      { classType: "KSampler", packId: "comfy-core", category: "core", count: 1 },
      { classType: "MysteryNode", packId: null, category: "unknown", count: 2 },
      { classType: "PackedNode", packId: "sample-pack", category: "custom", count: 1 },
    ]);
    expect(result.packs).toEqual(["sample-pack", "someone/aux-pack"]);
  });

  // CWF-DD-001 TR-05
  it("実行用形式だけから抽出できる（パックは不明になる）", () => {
    const result = extractDependencies({ apiPrompt: API_PROMPT, uiWorkflow: null });

    expect(result.nodes).toEqual([
      { classType: "CLIPTextEncode", packId: null, category: "unknown", count: 1 },
      { classType: "CheckpointLoaderSimple", packId: null, category: "unknown", count: 1 },
      { classType: "SampleCustomUpscaler", packId: null, category: "unknown", count: 1 },
    ]);
    expect(result.packs).toEqual([]);
    expect(result.models).toEqual([
      { fileName: "sample/base-model.safetensors", referencedBy: ["CheckpointLoaderSimple"] },
      { fileName: "upscale-x4.pth", referencedBy: ["SampleCustomUpscaler"] },
    ]);
  });

  it("画面用形式だけから抽出できる（widgets_values の配列とオブジェクト、properties.models）", () => {
    const result = extractDependencies({ apiPrompt: null, uiWorkflow: UI_WORKFLOW });

    expect(result.packs).toEqual(["sample-upscale-pack"]);
    expect(result.models).toEqual([
      { fileName: "sample/base-model.safetensors", referencedBy: ["CheckpointLoaderSimple"] },
      { fileName: "upscale-x4.pth", referencedBy: ["SampleCustomUpscaler"] },
    ]);
  });

  it("両方の形式があるとき、識別子は画面用形式から取り、出現数を二重に数えない", () => {
    const result = extractDependencies({
      apiPrompt: API_PROMPT,
      uiWorkflow: UI_WORKFLOW,
    });

    expect(result.nodes).toEqual([
      { classType: "CLIPTextEncode", packId: "comfy-core", category: "core", count: 1 },
      { classType: "CheckpointLoaderSimple", packId: "comfy-core", category: "core", count: 1 },
      { classType: "SampleCustomUpscaler", packId: "sample-upscale-pack", category: "custom", count: 1 },
    ]);
    expect(result.packs).toEqual(["sample-upscale-pack"]);
    // 区切り文字 \ を / に揃えて1つにまとめる。
    expect(result.models.map((model) => model.fileName)).toEqual([
      "sample/base-model.safetensors",
      "upscale-x4.pth",
    ]);
  });

  it("サブグラフの中のノードを数え、サブグラフを呼び出すノードは数えない", () => {
    const subgraphId = "a1b2c3d4-0000-4000-8000-000000000001";
    const uiWorkflow: JsonObject = {
      nodes: [
        { id: 1, type: subgraphId, properties: {} },
        { id: 2, type: "SaveImage", properties: { cnr_id: "comfy-core" } },
      ],
      links: [],
      definitions: {
        subgraphs: [
          {
            id: subgraphId,
            nodes: [
              {
                id: 10,
                type: "LoraLoader",
                properties: { cnr_id: "comfy-core" },
                widgets_values: ["styles/sample-lora.safetensors", 1, 1],
              },
              { id: 11, type: "InnerCustomNode", properties: { cnr_id: "inner-pack" } },
            ],
          },
        ],
      },
    };

    const result = extractDependencies({ apiPrompt: null, uiWorkflow });

    expect(result.nodes.map((node) => node.classType)).toEqual([
      "InnerCustomNode",
      "LoraLoader",
      "SaveImage",
    ]);
    expect(result.packs).toEqual(["inner-pack"]);
    expect(result.models).toEqual([
      { fileName: "styles/sample-lora.safetensors", referencedBy: ["LoraLoader"] },
    ]);
  });

  it("モデルの拡張子でない文字列と、壊れたノードを無視する", () => {
    const uiWorkflow: JsonObject = {
      nodes: [
        null,
        "not-a-node",
        { id: 1 },
        { id: 2, type: "" },
        {
          id: 3,
          type: "LoadImage",
          properties: { cnr_id: "comfy-core" },
          widgets_values: ["example.png", "  ", "MODEL.SAFETENSORS"],
        },
      ],
      links: [],
    };

    const result = extractDependencies({ apiPrompt: null, uiWorkflow });

    expect(result.nodes).toEqual([
      { classType: "LoadImage", packId: "comfy-core", category: "core", count: 1 },
    ]);
    expect(result.models).toEqual([
      { fileName: "MODEL.SAFETENSORS", referencedBy: ["LoadImage"] },
    ]);
  });

  it("両方 null なら空の一覧を返す", () => {
    expect(extractDependencies({ apiPrompt: null, uiWorkflow: null })).toEqual({
      nodes: [],
      packs: [],
      models: [],
    });
  });
});

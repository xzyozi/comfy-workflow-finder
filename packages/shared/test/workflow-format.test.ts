import { describe, expect, it } from "vitest";
import { classifyWorkflowJson } from "../src/index.js";
import { API_PROMPT, UI_WORKFLOW } from "./fixtures.js";

// CWF-DD-001 TR-03
describe("classifyWorkflowJson", () => {
  it("nodes と links が配列のものを画面用形式と判定する", () => {
    expect(classifyWorkflowJson(UI_WORKFLOW)).toBe("ui");
    expect(classifyWorkflowJson({ nodes: [], links: [] })).toBe("ui");
  });

  it("すべての値が class_type と inputs を持つものを実行用形式と判定する", () => {
    expect(classifyWorkflowJson(API_PROMPT)).toBe("api");
  });

  it("どちらでもないものを unknown と判定する", () => {
    expect(classifyWorkflowJson({})).toBe("unknown");
    expect(classifyWorkflowJson([])).toBe("unknown");
    expect(classifyWorkflowJson(null)).toBe("unknown");
    expect(classifyWorkflowJson("text")).toBe("unknown");
    expect(classifyWorkflowJson(1)).toBe("unknown");
    expect(classifyWorkflowJson({ nodes: [] })).toBe("unknown");
  });

  it("実行用形式のノードが1つでも条件を満たさなければ unknown と判定する", () => {
    expect(
      classifyWorkflowJson({
        "1": { class_type: "KSampler", inputs: {} },
        "2": { class_type: "", inputs: {} },
      }),
    ).toBe("unknown");
    expect(
      classifyWorkflowJson({ "1": { class_type: "KSampler", inputs: [] } }),
    ).toBe("unknown");
  });
});

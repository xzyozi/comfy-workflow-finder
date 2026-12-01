import { describe, expect, it } from "vitest";
import { parseComfyMeta } from "../src/index.js";
import { API_PROMPT, UI_WORKFLOW } from "./fixtures.js";

describe("parseComfyMeta", () => {
  // CWF-DD-001 TR-01
  it("JSON 文字列とオブジェクトで同じ結果になる", () => {
    const asObject = parseComfyMeta({ prompt: API_PROMPT, workflow: UI_WORKFLOW });
    const asString = parseComfyMeta(
      JSON.stringify({ prompt: API_PROMPT, workflow: UI_WORKFLOW }),
    );
    const nestedStrings = parseComfyMeta({
      prompt: JSON.stringify(API_PROMPT),
      workflow: JSON.stringify(UI_WORKFLOW),
    });

    expect(asObject).toEqual({
      status: "ok",
      apiPrompt: API_PROMPT,
      uiWorkflow: UI_WORKFLOW,
    });
    expect(asString).toEqual(asObject);
    expect(nestedStrings).toEqual(asObject);
  });

  it("片方の形式だけでも取り出せる", () => {
    expect(parseComfyMeta({ prompt: API_PROMPT })).toEqual({
      status: "ok",
      apiPrompt: API_PROMPT,
      uiWorkflow: null,
    });
    expect(parseComfyMeta({ workflow: UI_WORKFLOW })).toEqual({
      status: "ok",
      apiPrompt: null,
      uiWorkflow: UI_WORKFLOW,
    });
  });

  it("形式が合わない項目と壊れた項目は null にする", () => {
    expect(
      parseComfyMeta({ prompt: "{broken", workflow: UI_WORKFLOW }),
    ).toEqual({ status: "ok", apiPrompt: null, uiWorkflow: UI_WORKFLOW });
    // 画面用形式を prompt に入れた場合は、実行用形式として扱わない。
    expect(
      parseComfyMeta({ prompt: UI_WORKFLOW, workflow: API_PROMPT }),
    ).toEqual({ status: "invalid" });
  });

  // CWF-DD-001 TR-02
  it("壊れた入力に対して例外を投げず invalid を返す", () => {
    const inputs: unknown[] = [
      "{broken",
      "[]",
      "null",
      "42",
      [],
      null,
      undefined,
      42,
      true,
      {},
      { prompt: "{broken", workflow: "{broken" },
      { prompt: [], workflow: null },
    ];
    for (const input of inputs) {
      expect(parseComfyMeta(input)).toEqual({ status: "invalid" });
    }
  });
});

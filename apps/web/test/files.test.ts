import { describe, expect, it } from "vitest";
import { jsonFileName, safeFileName } from "../src/ui/files.js";

describe("files", () => {
  it("jsonFileName は二重の .json 拡張子を防ぐ", () => {
    expect(jsonFileName("model-archive_1_2_flow.json")).toBe("model-archive_1_2_flow.json");
    expect(jsonFileName("model-image_99")).toBe("model-image_99.json");
    expect(jsonFileName("///")).toBe("workflow.json");
    expect(safeFileName("a/b:c")).toBe("a_b_c");
  });
});

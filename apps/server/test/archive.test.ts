// テスト用の zip はテストの中で作る（NFR-04）。
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { type ArchiveSource, inspectArchive, inspectZipBytes, rejectReasonOf } from "../src/archive/inspect.js";
import { ApiError } from "../src/errors.js";

const UI_WORKFLOW = { nodes: [{ id: 1, type: "KSampler" }], links: [] };
const API_PROMPT = { "1": { class_type: "KSampler", inputs: {} } };

function json(value: unknown): Uint8Array {
  return strToU8(JSON.stringify(value));
}

function errorOf(action: () => unknown): ApiError {
  try {
    action();
  } catch (error) {
    if (error instanceof ApiError) {
      return error;
    }
    throw error;
  }
  throw new Error("例外が発生しませんでした");
}

function readUint32(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, true);
}

function writeUint32(bytes: Uint8Array, offset: number, value: number): void {
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(offset, value, true);
}

/** 1エントリの zip の「展開後のサイズ」を、ローカルヘッダーと中央ディレクトリの両方で書き換える。 */
function forgeUncompressedSize(zip: Uint8Array, size: number): void {
  expect(readUint32(zip, 0)).toBe(0x04034b50);
  writeUint32(zip, 22, size);
  for (let offset = 0; offset + 4 <= zip.length; offset += 1) {
    if (readUint32(zip, offset) === 0x02014b50) {
      writeUint32(zip, offset + 24, size);
      return;
    }
  }
  throw new Error("中央ディレクトリが見つかりません");
}

describe("rejectReasonOf", () => {
  it("展開先の外を指す名前・絶対パス・制御文字を含む名前を拒否する", () => {
    expect(rejectReasonOf("../evil.json")).toBe("PATH_TRAVERSAL");
    expect(rejectReasonOf("sub/../../evil.json")).toBe("PATH_TRAVERSAL");
    expect(rejectReasonOf("..\\evil.json")).toBe("PATH_TRAVERSAL");
    expect(rejectReasonOf("/etc/evil.json")).toBe("ABSOLUTE_PATH");
    expect(rejectReasonOf("C:/evil.json")).toBe("ABSOLUTE_PATH");
    expect(rejectReasonOf("\\evil.json")).toBe("ABSOLUTE_PATH");
    expect(rejectReasonOf("bad\u0001.json")).toBe("INVALID_NAME");
    expect(rejectReasonOf("bad\u0000.json")).toBe("INVALID_NAME");
    expect(rejectReasonOf("workflows/ok..json")).toBeNull();
    expect(rejectReasonOf("workflows/ok.json")).toBeNull();
  });
});

describe("inspectZipBytes", () => {
  // CWF-DD-001 TR-12、CWF-IF-001 TR-IF-07
  it("拒否したエントリを一覧に分け、内容を読まない", () => {
    const zip = zipSync({
      "../evil.json": json(UI_WORKFLOW),
      "/abs.json": json(UI_WORKFLOW),
      "C:/win.json": json(UI_WORKFLOW),
      "bad\u0001.json": json(UI_WORKFLOW),
      "workflows/ok.json": json(UI_WORKFLOW),
    });

    const result = inspectZipBytes(zip);

    expect(result.rejectedEntries).toEqual([
      { path: "../evil.json", reason: "PATH_TRAVERSAL" },
      { path: "/abs.json", reason: "ABSOLUTE_PATH" },
      { path: "C:/win.json", reason: "ABSOLUTE_PATH" },
      { path: "bad\u0001.json", reason: "INVALID_NAME" },
    ]);
    expect(result.entries.map((entry) => entry.path)).toEqual(["workflows/ok.json"]);
    expect(result.workflows.map((workflow) => workflow.entryPath)).toEqual(["workflows/ok.json"]);
  });

  it("JSON のエントリだけを解析し、形式ごとに取り出す", () => {
    const zip = zipSync({
      "ui.json": json(UI_WORKFLOW),
      "nested/api.JSON": json(API_PROMPT),
      "other.json": json({ foo: 1 }),
      "broken.json": strToU8("{"),
      "bom.json": strToU8(`\uFEFF${JSON.stringify(UI_WORKFLOW)}`),
      "latin1.json": new Uint8Array([0xff, 0xfe, 0x7b]),
      "readme.txt": strToU8("hello"),
      "folder/": new Uint8Array(0),
    });

    const result = inspectZipBytes(zip);

    expect(result.archiveSizeBytes).toBe(zip.byteLength);
    expect(result.entries.map((entry) => entry.path).sort()).toEqual([
      "bom.json",
      "broken.json",
      "latin1.json",
      "nested/api.JSON",
      "other.json",
      "readme.txt",
      "ui.json",
    ]);
    expect(result.workflows).toEqual(
      expect.arrayContaining([
        { entryPath: "ui.json", apiPrompt: null, uiWorkflow: UI_WORKFLOW },
        { entryPath: "nested/api.JSON", apiPrompt: API_PROMPT, uiWorkflow: null },
        { entryPath: "bom.json", apiPrompt: null, uiWorkflow: UI_WORKFLOW },
      ]),
    );
    expect(result.workflows).toHaveLength(3);
    // broken.json と latin1.json。other.json はワークフローでないため数えない。
    expect(result.invalidJsonCount).toBe(2);
  });

  it("zip として読めないものは ARCHIVE_INVALID にする", () => {
    expect(errorOf(() => inspectZipBytes(strToU8("not a zip"))).code).toBe("ARCHIVE_INVALID");
  });

  it("エントリ数と展開後の合計の上限を超えたら ARCHIVE_INVALID にする", () => {
    const zip = zipSync({ "a.json": json(UI_WORKFLOW), "b.json": json(UI_WORKFLOW), "c.json": json(UI_WORKFLOW) });
    const limits = { maxEntries: 2_000, maxTotalBytes: 1_000_000, maxJsonEntryBytes: 1_000_000 };

    expect(errorOf(() => inspectZipBytes(zip, { ...limits, maxEntries: 2 })).code).toBe("ARCHIVE_INVALID");
    expect(errorOf(() => inspectZipBytes(zip, { ...limits, maxTotalBytes: 10 })).code).toBe("ARCHIVE_INVALID");
  });

  // CWF-DD-001 TR-11、CWF-IF-001 TR-IF-08
  it("申告サイズが上限を超える JSON エントリは展開せずに数える", () => {
    const zip = zipSync({ "big.json": json({ ...UI_WORKFLOW, pad: "x".repeat(2_000) }) });

    const result = inspectZipBytes(zip, { maxEntries: 10, maxTotalBytes: 1_000_000, maxJsonEntryBytes: 1_000 });

    expect(result.workflows).toEqual([]);
    expect(result.invalidJsonCount).toBe(1);
  });

  it("申告サイズを偽った JSON エントリも、展開量が上限を超えた時点で打ち切る", () => {
    const zip = zipSync({ "forged.json": json({ ...UI_WORKFLOW, pad: "x".repeat(5_000) }) });
    forgeUncompressedSize(zip, 10);

    const result = inspectZipBytes(zip, { maxEntries: 10, maxTotalBytes: 1_000_000, maxJsonEntryBytes: 1_000 });

    expect(result.entries).toEqual([{ path: "forged.json", sizeBytes: 10 }]);
    expect(result.workflows).toEqual([]);
    expect(result.invalidJsonCount).toBe(1);
  });
});

describe("inspectArchive", () => {
  function source(files: unknown[], zip: Uint8Array = zipSync({ "ui.json": json(UI_WORKFLOW) })) {
    const calls: string[] = [];
    const archiveSource: ArchiveSource = {
      async getJson(_ifId, path) {
        calls.push(`json:${path}`);
        return { id: 9, files };
      },
      async getBytes(url, maxBytes) {
        calls.push(`bytes:${url}:${maxBytes}`);
        return zip;
      },
    };
    return { archiveSource, calls };
  }

  const zipFile = { id: 5, name: "workflow.zip", sizeKB: 1, downloadUrl: "https://civitai.com/api/download/models/9" };

  it("モデルバージョンからファイルを特定して取得し、検査する", async () => {
    const { archiveSource, calls } = source([{ id: 4, name: "other.zip" }, zipFile]);

    const result = await inspectArchive(archiveSource, { modelVersionId: 9, fileId: 5, maxBytes: 4_096 }, "r1");

    expect(calls).toEqual([
      "json:/api/v1/model-versions/9",
      "bytes:https://civitai.com/api/download/models/9:4096",
    ]);
    expect(result.workflows).toEqual([{ entryPath: "ui.json", apiPrompt: null, uiWorkflow: UI_WORKFLOW }]);
  });

  it("ファイルがなければ NOT_FOUND、zip でなければ ARCHIVE_INVALID にする", async () => {
    await expect(
      inspectArchive(source([zipFile]).archiveSource, { modelVersionId: 9, fileId: 6, maxBytes: 4_096 }, "r1"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      inspectArchive(
        source([{ ...zipFile, name: "workflow.json" }]).archiveSource,
        { modelVersionId: 9, fileId: 5, maxBytes: 4_096 },
        "r1",
      ),
    ).rejects.toMatchObject({ code: "ARCHIVE_INVALID" });
  });

  it("申告サイズが上限を超えたら取得せずに ARCHIVE_TOO_LARGE にする", async () => {
    const { archiveSource, calls } = source([{ ...zipFile, sizeKB: 10 }]);

    await expect(
      inspectArchive(archiveSource, { modelVersionId: 9, fileId: 5, maxBytes: 1_024 }, "r1"),
    ).rejects.toMatchObject({ code: "ARCHIVE_TOO_LARGE" });
    expect(calls).toEqual(["json:/api/v1/model-versions/9"]);
  });
});

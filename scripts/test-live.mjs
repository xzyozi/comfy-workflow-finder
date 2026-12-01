// 実 Civitai API への疎通確認（CWF-ENV-001 QG-008）。通常の CI では実行せず、手動で実行する。
import assert from "node:assert/strict";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");

const { loadConfig } = await import(pathToFileURL(path.join(repoRoot, "apps/server/dist/config.js")).href);
const { startAppServer } = await import(pathToFileURL(path.join(repoRoot, "apps/server/dist/server.js")).href);

async function getJson(baseUrl, pathname) {
  const response = await fetch(`${baseUrl}${pathname}`, { headers: { Accept: "application/json" } });
  const body = await response.json();
  return { status: response.status, body };
}

const config = loadConfig(
  { ...process.env, HOST: "127.0.0.1", PORT: "0" },
  { staticDir: path.join(repoRoot, "apps/web/dist") },
);

const server = await startAppServer(config, { version: "live-test" });

try {
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  const baseUrl = `http://127.0.0.1:${address.port}`;

  // 1. IF-001: ワークフロー検索とカーソル・フィルタ
  const search = await getJson(baseUrl, "/api/v1/workflows?limit=20");
  assert.equal(search.status, 200, JSON.stringify(search.body));
  assert.ok(Array.isArray(search.body.items) && search.body.items.length > 0, "IF-001 の件数が 0 件です");
  process.stdout.write(`[test:live] IF-001 OK: ${search.body.items.length} items\n`);

  const filtered = await getJson(baseUrl, "/api/v1/workflows?limit=5&sort=Newest&period=Month");
  assert.equal(filtered.status, 200, JSON.stringify(filtered.body));
  assert.ok(Array.isArray(filtered.body.items));
  process.stdout.write(`[test:live] IF-001 filtered OK: ${filtered.body.items.length} items\n`);

  // 2. IF-002: 画像メタデータからのワークフロー抽出（入れ子 meta.meta.comfy を含む）
  const images = await getJson(baseUrl, "/api/v1/image-workflows?modelId=618578&limit=10");
  assert.equal(images.status, 200, JSON.stringify(images.body));
  assert.ok(images.body.counts.fetched > 0, "IF-002 の取得件数が 0 件です");
  assert.ok(images.body.workflows.length > 0, "IF-002 で meta.comfy を抽出できませんでした");
  process.stdout.write(
    `[test:live] IF-002 OK: fetched=${images.body.counts.fetched}, workflows=${images.body.workflows.length}\n`,
  );

  // 3. IF-003: 公開 zip の取得と展開検査（リダイレクト先のホスト確認を含む）
  const zipCandidates = [];
  for (const item of search.body.items) {
    for (const version of item.versions ?? []) {
      for (const file of version.files ?? []) {
        if (file.isZip && (file.sizeBytes === null || file.sizeBytes <= 5 * 1024 * 1024)) {
          zipCandidates.push({ modelVersionId: version.modelVersionId, fileId: file.fileId, name: file.name });
        }
      }
    }
  }
  assert.ok(zipCandidates.length > 0, "IF-003 テスト用の zip 候補が見つかりませんでした");

  let archiveChecked = false;
  for (const candidate of zipCandidates.slice(0, 8)) {
    const archive = await getJson(baseUrl, `/api/v1/archives/${candidate.modelVersionId}/${candidate.fileId}`);
    if (archive.status === 200) {
      assert.ok(Array.isArray(archive.body.entries) && archive.body.entries.length > 0);
      process.stdout.write(
        `[test:live] IF-003 OK (${candidate.name}): entries=${archive.body.entries.length}, workflows=${archive.body.workflows.length}\n`,
      );
      archiveChecked = true;
      break;
    }
    // 未認証時にログイン必須モデルで 401 -> 502 になる場合だけは次の候補を試す
    assert.equal(archive.status, 502, JSON.stringify(archive.body));
    assert.notEqual(archive.body?.error?.message, "許可されていない配布元のため取得しません");
  }
  assert.ok(archiveChecked, "IF-003 で公開 zip を1件も検証できませんでした");
} finally {
  await new Promise((resolve) => server.close(resolve));
}

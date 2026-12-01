// control-sync-ui を libs/control-sync-ui に取得し、版を固定する（CWF-ENV-001 §4.2、§4.6）。
// 本リポジトリ（SHA-256）と control-sync-ui（SHA-1）はハッシュ形式が異なり、
// Git サブモジュールにできないため、このスクリプトで取得する。
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

// 版を更新するときは、タグとコミット ID を同時に変える。
const REPOSITORY_URL = "https://github.com/xzyozi/control-sync-ui.git";
const TAG = "v0.2.1";
const COMMIT = "86d9c3705872d7c04602d63423399d19d88eaca5";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const targetDir = path.join(repoRoot, "libs", "control-sync-ui");
const shownDir = path.relative(repoRoot, targetDir).split(path.sep).join("/");

function log(message) {
  console.log(`[fetch-control-sync-ui] ${message}`);
}

function fail(message) {
  console.error(`[fetch-control-sync-ui] ${message}`);
  process.exit(1);
}

function git(args, stdio = "pipe") {
  const result = spawnSync("git", args, { encoding: "utf8", stdio });
  if (result.error) {
    fail(`git を実行できません: ${result.error.message}`);
  }
  return result;
}

function headCommit(dir) {
  const result = git(["-C", dir, "rev-parse", "HEAD"]);
  return result.status === 0 ? result.stdout.trim() : null;
}

if (existsSync(targetDir)) {
  const head = headCommit(targetDir);
  if (head === COMMIT) {
    log(`取得済みです（${TAG}、${COMMIT}）。`);
    process.exit(0);
  }
  fail(
    `${shownDir} に別の版（${head ?? "不明"}）があります。フォルダを削除してから再実行してください。`,
  );
}

log(`${REPOSITORY_URL} の ${TAG} を ${shownDir} に取得します。`);
const clone = git(
  [
    "-c",
    "advice.detachedHead=false",
    "clone",
    "--quiet",
    "--depth",
    "1",
    "--branch",
    TAG,
    REPOSITORY_URL,
    targetDir,
  ],
  "inherit",
);
if (clone.status !== 0) {
  fail("clone に失敗しました。");
}

const head = headCommit(targetDir);
if (head !== COMMIT) {
  rmSync(targetDir, { recursive: true, force: true });
  fail(
    `${TAG} のコミット（${head ?? "不明"}）が、固定したコミット（${COMMIT}）と一致しません。取得したフォルダを削除しました。`,
  );
}

log(`取得しました（${TAG}、${COMMIT}）。`);

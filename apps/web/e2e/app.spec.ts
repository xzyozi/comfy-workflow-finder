// E2E テスト（CWF-DD-001 TR-16、TR-21、TR-22、TR-24）。
import { readFile } from "node:fs/promises";
import { type Page, expect, test } from "@playwright/test";
import { UI_WORKFLOW } from "./mock-data.mjs";

async function collect(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByLabel("キーワード").fill("sample");
  await page.getByRole("button", { name: "取得する" }).click();
  await expect(page.getByText("取得が完了しました（3 件、3 ページ）")).toBeVisible();
}

test("TR-21: 検索 → 一覧 → 詳細 → JSON 保存", async ({ page }) => {
  await collect(page);

  await page.getByRole("button", { name: /Sample Workflow One/ }).click();
  await expect(page.getByRole("heading", { name: "Sample Workflow One" })).toBeVisible();

  await page.getByRole("button", { name: "画像からワークフローを取り出す" }).click();
  await expect(page.getByText("1 件のワークフローを追加しました")).toBeVisible();
  await expect(page.getByText("sample-upscale-pack").first()).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "JSON を保存", exact: true }).click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toMatch(/\.json$/);
  const downloadedPath = await download.path();
  expect(JSON.parse(await readFile(downloadedPath, "utf8"))).toEqual(UI_WORKFLOW);
});

test("詳細はモーダルで開き、Esc キーと閉じるボタンで閉じる", async ({ page }) => {
  await collect(page);
  await expect(page.locator(".results .card")).toHaveCount(3);

  const card = page.getByRole("button", { name: /Sample Workflow One/ });
  const dialog = page.getByRole("dialog");
  await card.click();
  await expect(dialog.getByRole("heading", { name: "Sample Workflow One" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await card.click();
  await dialog.getByRole("button", { name: "閉じる" }).click();
  await expect(dialog).toHaveCount(0);
});

test("検索条件を折りたたむと要約を表示し、折りたたんだまま取得できる", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("キーワード").fill("sample");
  await page.getByRole("button", { name: "▲ 条件を隠す" }).click();

  await expect(page.getByLabel("キーワード")).toBeHidden();
  await expect(page.getByText("キーワード: sample")).toBeVisible();
  await page.getByRole("button", { name: "取得する" }).click();
  await expect(page.getByText("取得が完了しました（3 件、3 ページ）")).toBeVisible();

  await page.getByRole("button", { name: "▼ 条件を表示（1）" }).click();
  await expect(page.getByLabel("キーワード")).toHaveValue("sample");
});

test("TR-22: 説明文 HTML のスクリプトとイベント属性を実行しない", async ({ page }) => {
  await collect(page);
  await page.getByRole("button", { name: /Sample Workflow One/ }).click();

  const description = page.locator(".description");
  await expect(description).toContainText("safe text");
  await expect(description.locator("script, img, iframe, [onerror], [onclick]")).toHaveCount(0);
  await expect(description.locator('a[href^="javascript:"]')).toHaveCount(0);
  await expect(description.getByRole("link", { name: "docs" })).toHaveAttribute("rel", "noopener noreferrer");

  await description.getByText("bad link").click();
  expect(await page.evaluate(() => (window as unknown as { __xss?: string }).__xss)).toBeUndefined();
});

test("TR-24: 2つ目のタブでは「別のタブで使用中」と表示し、状態を変更しない", async ({ context }) => {
  const first = await context.newPage();
  await first.goto("/");
  await expect(first.getByRole("button", { name: "取得する" })).toBeVisible();

  const second = await context.newPage();
  await second.goto("/");
  await expect(second.getByText("別のタブで使用中です")).toBeVisible();
  await expect(second.getByRole("button", { name: "取得する" })).toHaveCount(0);
});

test("再読み込みしても、取得済みの結果とお気に入りが残る", async ({ page }) => {
  await collect(page);
  await page.getByRole("button", { name: /Sample Workflow Two/ }).click();
  await page.getByRole("button", { name: "☆ お気に入りに追加" }).click();
  await expect(page.getByRole("button", { name: "★ お気に入りから外す" })).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: "ライブラリ" }).click();
  await expect(page.getByTestId("result-count")).toHaveText("3 件");
  await page.getByLabel("お気に入りだけ").check();
  await expect(page.getByTestId("result-count")).toHaveText("1 件");
});

function bulkItem(id: number) {
  return {
    civitaiModelId: id,
    name: `Bulk item-${id}`,
    creatorUsername: null,
    descriptionHtml: `<p>bulk description ${id}</p>`,
    tags: ["bulk"],
    baseModels: ["SDXL 1.0"],
    stats: { downloadCount: id, thumbsUpCount: 0 },
    thumbnailUrl: null,
    license: { allowCommercialUse: [], allowDerivatives: null },
    pageUrl: `https://civitai.com/models/${id}`,
    versions: [],
    fetchedAt: "2026-12-01T00:00:00.000Z",
  };
}

test("TR-16: 5,000 件の収集結果でキーワード検索の結果が 1 秒以内に表示される", async ({ page }) => {
  const items: Record<string, ReturnType<typeof bulkItem>> = {};
  for (let id = 1; id <= 5_000; id += 1) {
    items[`model:${id}`] = bulkItem(id);
  }
  const exportFile = {
    format: "comfy-workflow-finder.export",
    formatVersion: 1,
    exportedAt: "2026-12-01T00:00:00.000Z",
    appVersion: "e2e",
    state: { schemaVersion: 1, items, documents: {}, notes: {}, searchHistory: [] },
  };

  await page.goto("/");
  await page.getByRole("button", { name: "データ" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByLabel("書き出しファイルを読み込む").setInputFiles({
    name: "bulk.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(exportFile)),
  });
  await expect(page.getByText("読み込みました")).toBeVisible({ timeout: 20_000 });

  await page.getByRole("button", { name: "ライブラリ" }).click();
  await expect(page.getByTestId("result-count")).toHaveText("5000 件");

  const startedAt = Date.now();
  await page.getByLabel("キーワード").fill("item-4999");
  await expect(page.getByTestId("result-count")).toHaveText("1 件");
  const elapsedMs = Date.now() - startedAt;

  expect(elapsedMs).toBeLessThan(1_000);
});

test("UI から NSFW（成人向け）の取得とライブラリ表示を切り替えられる", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("NSFW（成人向け）を含める").check();
  await page.getByRole("button", { name: "取得する" }).click();
  await expect(page.getByText("取得が完了しました（4 件、3 ページ）")).toBeVisible();
  await expect(page.getByRole("button", { name: /\[NSFW\] Sample Workflow NSFW/ })).toBeVisible();

  await page.getByRole("button", { name: "ライブラリ" }).click();
  await expect(page.getByTestId("result-count")).toHaveText("3 件");
  await page.getByLabel("NSFW（成人向け）を含める").check();
  await expect(page.getByTestId("result-count")).toHaveText("4 件");
});

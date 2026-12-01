// ファイルの保存とクリップボードへのコピー。

/** テキストをファイルとして保存させる（ブラウザのダウンロード）。 */
export function saveTextFile(fileName: string, text: string, mimeType = "application/json"): void {
  const blob = new Blob([text], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // ダウンロードの開始後に解放する。
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** 2スペースの字下げをした JSON（末尾は改行）。 */
export function formatJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** ファイル名に使えない文字を置き換える。 */
export function safeFileName(base: string): string {
  const cleaned = base.replace(/[^\p{L}\p{N}._-]+/gu, "_").replace(/^_+|_+$/g, "");
  return (cleaned === "" ? "workflow" : cleaned).slice(0, 100);
}

/** 二重の `.json` 拡張子を避けて JSON ファイル名を作る。 */
export function jsonFileName(base: string): string {
  const stem = safeFileName(base).replace(/\.json$/i, "");
  return `${stem === "" ? "workflow" : stem}.json`;
}

export async function copyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}

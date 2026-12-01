// ビルド済み UI の配信。指定したフォルダの外にあるファイルは返さない。
import { stat } from "node:fs/promises";
import path from "node:path";

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

export function contentTypeOf(filePath: string): string {
  return CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? "application/octet-stream";
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === "" || !(relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative));
}

async function isFile(filePath: string): Promise<boolean> {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}

/**
 * URL のパスに対応するファイルを決める。返せるものがなければ null。
 * ファイルがなければ index.html を返す（画面の再読み込みに対応するため）。
 */
export async function resolveStaticFile(staticDir: string, pathname: string): Promise<string | null> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) {
    return null;
  }
  const root = path.resolve(staticDir);
  const target = path.resolve(root, `.${decoded.startsWith("/") ? decoded : `/${decoded}`}`);
  if (!isInside(root, target)) {
    return null;
  }
  if (await isFile(target)) {
    return target;
  }
  const index = path.join(root, "index.html");
  return (await isFile(index)) ? index : null;
}

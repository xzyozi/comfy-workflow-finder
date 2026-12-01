// 環境変数で変えない既定値・上限値（CWF-DD-001 §1.3、#20 確定）。
// 環境変数で変えられる値は config.ts（CWF-ENV-001 §4.5）にある。

/** zip 取得（IF-104）の1回のタイムアウト。 */
export const ARCHIVE_TIMEOUT_MS = 300_000;
/** これを超える `Retry-After` を指示されたら、再試行せず失敗とする。 */
export const RETRY_AFTER_MAX_SEC = 120;
/** `Retry-After` がない場合の待ち時間（再試行の1回目、2回目、3回目以降）。 */
export const RETRY_BACKOFF_MS: readonly number[] = [2_000, 4_000, 8_000];
/** 配布ファイルのリダイレクトを辿る上限。 */
export const MAX_REDIRECTS = 5;
/** zip のエントリ数の上限。 */
export const ARCHIVE_MAX_ENTRIES = 2_000;
/** zip の展開後の合計（申告値）の上限。 */
export const ARCHIVE_MAX_TOTAL_BYTES = 209_715_200;
/** JSON エントリ1件の展開後の上限。 */
export const JSON_ENTRY_MAX_BYTES = 10_485_760;
/** 説明文 HTML の上限（文字数）。 */
export const DESCRIPTION_MAX_CHARS = 50_000;

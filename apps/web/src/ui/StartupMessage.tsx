export type StartupStatus = "loading" | "locked" | "unsupported" | "failed";

const MESSAGES: Readonly<Record<StartupStatus, string>> = {
  loading: "読み込み中です…",
  locked: "別のタブで使用中です。このタブを閉じて、使用中のタブを使ってください。",
  unsupported: "このブラウザには対応していません（Web Locks API と IndexedDB が必要です）。",
  failed: "保存済みのデータを読み込めませんでした。保存領域は削除していません。",
};

export function StartupMessage({ status }: { readonly status: StartupStatus }) {
  return (
    <main className="startup">
      <h1>ComfyUI ワークフロー検索</h1>
      <p aria-live="polite">{MESSAGES[status]}</p>
    </main>
  );
}

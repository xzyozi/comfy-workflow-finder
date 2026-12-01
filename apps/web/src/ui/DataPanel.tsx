// データ画面（CWF-DD-001 F-W05、F-W04）。書き出しと読み込み。
import { type ChangeEvent, useState } from "react";
import {
  MAX_IMPORT_BYTES,
  createExportFile,
  exportFileName,
  parseImportText,
  serializeExportFile,
} from "../app/transfer.js";
import { saveTextFile } from "./files.js";
import { messageOf, useAppState, useServices } from "./services.js";

export function DataPanel() {
  const { store, appVersion } = useServices();
  const state = useAppState();
  const [message, setMessage] = useState<string | null>(null);

  const exportState = () => {
    const now = new Date();
    saveTextFile(exportFileName(now), serializeExportFile(createExportFile(state, { now, appVersion })));
    setMessage("書き出しました");
  };

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (file === undefined) {
      return;
    }
    try {
      if (file.size > MAX_IMPORT_BYTES) {
        setMessage("ファイルが大きすぎます（上限 200 MiB）");
        return;
      }
      const parsed = parseImportText(await file.text());
      if (!parsed.ok) {
        setMessage(`読み込めません: ${parsed.reason}`);
        return;
      }
      if (!window.confirm("現在の状態を、読み込んだファイルの内容で置き換えます。よろしいですか？")) {
        setMessage("読み込みを取り消しました");
        return;
      }
      await store.importState(parsed.state);
      setMessage("読み込みました");
    } catch (error) {
      setMessage(messageOf(error));
    } finally {
      input.value = "";
    }
  };

  return (
    <section aria-labelledby="data-heading">
      <h2 id="data-heading">データの書き出しと読み込み</h2>
      <div className="stats-grid">
        <div className="stat-card">
          <span className="stat-value">{Object.keys(state.items).length.toLocaleString("ja-JP")}</span>
          <span className="stat-label">取得済みモデル</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{Object.keys(state.documents).length.toLocaleString("ja-JP")}</span>
          <span className="stat-label">ワークフロー</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{Object.keys(state.notes).length.toLocaleString("ja-JP")}</span>
          <span className="stat-label">お気に入り・メモ</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{state.searchHistory.length.toLocaleString("ja-JP")}</span>
          <span className="stat-label">検索履歴</span>
        </div>
      </div>

      <div className="data-box">
        <div className="actions">
          <button className="btn btn-primary" type="button" onClick={exportState}>
            書き出す
          </button>
        </div>
        <label className="import-label">
          書き出しファイルを読み込む
          <input type="file" accept="application/json,.json" onChange={importFile} />
        </label>
        {message === null ? null : (
          <p className="status" aria-live="polite">
            {message}
          </p>
        )}
      </div>

      <h3>検索履歴</h3>
      {state.searchHistory.length === 0 ? (
        <p className="empty">まだありません。</p>
      ) : (
        <ol className="history">
          {state.searchHistory.map((entry) => (
            <li key={`${entry.recordedAt}-${entry.stopReason}-${entry.itemCount}-${JSON.stringify(entry.conditions)}`}>
              {entry.recordedAt} ・ {entry.conditions.query ?? "キーワードなし"}
              {entry.conditions.nsfw ? "（NSFW含む）" : ""} ・ {entry.itemCount} 件 ・ {entry.stopReason}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

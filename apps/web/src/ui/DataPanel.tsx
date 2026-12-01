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
      <p>
        取得済み {Object.keys(state.items).length} 件、ワークフロー {Object.keys(state.documents).length} 件、お気に入り・メモ{" "}
        {Object.keys(state.notes).length} 件、検索履歴 {state.searchHistory.length} 件
      </p>
      <div className="actions">
        <button type="button" onClick={exportState}>
          書き出す
        </button>
      </div>
      <label>
        書き出しファイルを読み込む
        <input type="file" accept="application/json,.json" onChange={importFile} />
      </label>
      {message === null ? null : (
        <p className="status" aria-live="polite">
          {message}
        </p>
      )}
      <h3>検索履歴</h3>
      {state.searchHistory.length === 0 ? (
        <p>まだありません。</p>
      ) : (
        <ol className="history">
          {state.searchHistory.map((entry) => (
            <li key={`${entry.recordedAt}-${entry.stopReason}-${entry.itemCount}-${JSON.stringify(entry.conditions)}`}>
              {entry.recordedAt} ・ {entry.conditions.query ?? "キーワードなし"} ・ {entry.itemCount} 件 ・ {entry.stopReason}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

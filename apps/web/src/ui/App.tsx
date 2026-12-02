// 画面全体（CWF-DD-001 F-W05）。検索・ライブラリ・データの切り替えと、詳細表示。
import { useEffect, useRef, useState } from "react";
import { DataPanel } from "./DataPanel.js";
import { DetailPanel } from "./DetailPanel.js";
import { LibraryPanel } from "./LibraryPanel.js";
import { SearchPanel } from "./SearchPanel.js";
import { type AppServices, ServicesContext, useAppState } from "./services.js";

type Tab = "search" | "library" | "data";

const TABS: readonly { readonly id: Tab; readonly label: string }[] = [
  { id: "search", label: "検索" },
  { id: "library", label: "ライブラリ" },
  { id: "data", label: "データ" },
];

function HeaderSummary() {
  const state = useAppState();
  const itemCount = Object.keys(state.items).length;
  const docCount = Object.keys(state.documents).length;
  return (
    <span className="header-summary">
      保存済み {itemCount.toLocaleString("ja-JP")} 件 / ワークフロー {docCount.toLocaleString("ja-JP")} 件
    </span>
  );
}

/**
 * 詳細をモーダルで表示する（docs/analysis/Civitai風カードUIフォーマット.md §3.3）。
 * 閉じるボタン、Esc キー（ネイティブの close イベント）、外側のクリックで閉じる。
 */
function DetailDialog({ unitKey, onClose }: { readonly unitKey: string; readonly onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog !== null && !dialog.open) {
      dialog.showModal();
    }
    // 閉じるときは要素ごと外す。DOM から外れたモーダルは最前面の層からも外れるため、close() は呼ばない。
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) {
      return;
    }
    // 外側（背景）のクリックは dialog 要素自身が対象になる。中身のクリックは子要素が対象になる。
    // キーボードでは Esc キー（ネイティブの close イベント）と閉じるボタンで同じ操作ができる。
    const onBackdropClick = (event: MouseEvent) => {
      if (event.target === dialog) {
        onClose();
      }
    };
    dialog.addEventListener("click", onBackdropClick);
    dialog.addEventListener("close", onClose);
    return () => {
      dialog.removeEventListener("click", onBackdropClick);
      dialog.removeEventListener("close", onClose);
    };
  }, [onClose]);

  return (
    <dialog ref={dialogRef} className="detail-dialog" aria-labelledby="detail-heading">
      <DetailPanel unitKey={unitKey} onClose={onClose} />
    </dialog>
  );
}

export function App({ services }: { readonly services: AppServices }) {
  const [tab, setTab] = useState<Tab>("search");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  return (
    <ServicesContext.Provider value={services}>
      <header className="app-header">
        <div className="header-brand">
          <h1>ComfyUI ワークフロー検索</h1>
          <HeaderSummary />
        </div>
        <nav className="app-nav" aria-label="画面の切り替え">
          {TABS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              aria-pressed={tab === entry.id}
              className={tab === entry.id ? "tab active" : "tab"}
              onClick={() => setTab(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </nav>
      </header>
      <div className="layout">
        <main className="panel">
          {tab === "search" ? <SearchPanel selectedKey={selectedKey} onSelect={setSelectedKey} /> : null}
          {tab === "library" ? <LibraryPanel selectedKey={selectedKey} onSelect={setSelectedKey} /> : null}
          {tab === "data" ? <DataPanel /> : null}
        </main>
      </div>
      {selectedKey === null ? null : (
        <DetailDialog key={selectedKey} unitKey={selectedKey} onClose={() => setSelectedKey(null)} />
      )}
    </ServicesContext.Provider>
  );
}

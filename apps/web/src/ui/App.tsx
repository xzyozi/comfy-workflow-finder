// 画面全体（CWF-DD-001 F-W05）。検索・ライブラリ・データの切り替えと、詳細表示。
import { useState } from "react";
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
        <aside className="detail" aria-label="詳細">
          {selectedKey === null ? (
            <p className="empty">左の一覧から項目を選ぶと、ここに詳細・依存関係・JSON 操作を表示します。</p>
          ) : (
            <DetailPanel unitKey={selectedKey} onClose={() => setSelectedKey(null)} />
          )}
        </aside>
      </div>
    </ServicesContext.Provider>
  );
}

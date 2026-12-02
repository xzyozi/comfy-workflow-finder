// ライブラリ画面（CWF-DD-001 F-W05、F-W02）。取得済みの結果を横断検索する。中継サーバーへ通信しない。
import { useDeferredValue, useMemo, useState } from "react";
import { FilterPanel, summaryOf } from "./FilterPanel.js";
import { ResultList, entryOfUnit } from "./ResultList.js";
import { useAppState, useServices } from "./services.js";

export function LibraryPanel({
  selectedKey,
  onSelect,
}: {
  readonly selectedKey: string | null;
  readonly onSelect: (key: string) => void;
}) {
  const { searcher } = useServices();
  const state = useAppState();
  const [keywords, setKeywords] = useState("");
  const [packId, setPackId] = useState("");
  const [baseModel, setBaseModel] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [includeNsfw, setIncludeNsfw] = useState(false);
  const deferredKeywords = useDeferredValue(keywords);

  const packOptions = useMemo(
    () => [...new Set(Object.values(state.documents).flatMap((document) => document.dependencies.packs))].sort(),
    [state.documents],
  );
  const baseModelOptions = useMemo(
    () => [...new Set(Object.values(state.items).flatMap((item) => item.baseModels))].sort(),
    [state.items],
  );

  const entries = useMemo(
    () =>
      searcher
        .search(state, {
          keywords: deferredKeywords,
          packIds: packId === "" ? [] : [packId],
          baseModel: baseModel === "" ? null : baseModel,
          favoritesOnly,
          includeNsfw,
        })
        .map((unit) => entryOfUnit(unit, state.notes[unit.key]?.favorite === true)),
    [searcher, state, deferredKeywords, packId, baseModel, favoritesOnly, includeNsfw],
  );

  const { summary, count } = summaryOf([
    keywords.trim() === "" ? null : `キーワード: ${keywords.trim()}`,
    packId === "" ? null : `パック: ${packId}`,
    baseModel === "" ? null : `ベースモデル: ${baseModel}`,
    favoritesOnly ? "お気に入りだけ" : null,
    includeNsfw ? "NSFW を含む" : null,
  ]);

  return (
    <section aria-labelledby="library-heading">
      <FilterPanel headingId="library-heading" heading="ライブラリ（取得済みの結果）" summary={summary} activeCount={count}>
        <div className="form">
          <label>
            キーワード
            <input
              type="search"
              value={keywords}
              placeholder="名前・説明・タグ・ノード名・モデル名で絞り込み"
              onChange={(event) => setKeywords(event.target.value)}
            />
          </label>
          <div className="form-grid">
            <label>
              カスタムノードパック
              <select value={packId} onChange={(event) => setPackId(event.target.value)}>
                <option value="">指定しない</option>
                {packOptions.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <label>
              ベースモデル
              <select value={baseModel} onChange={(event) => setBaseModel(event.target.value)}>
                <option value="">指定しない</option>
                {baseModelOptions.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="form-checks">
            <label className="inline">
              <input type="checkbox" checked={favoritesOnly} onChange={(event) => setFavoritesOnly(event.target.checked)} />
              お気に入りだけ
            </label>
            <label className="inline">
              <input type="checkbox" checked={includeNsfw} onChange={(event) => setIncludeNsfw(event.target.checked)} />
              NSFW（成人向け）を含める
            </label>
          </div>
        </div>
      </FilterPanel>
      <p className="status" data-testid="result-count" aria-live="polite">
        {entries.length} 件
      </p>
      <ResultList entries={entries} selectedKey={selectedKey} onSelect={onSelect} />
    </section>
  );
}

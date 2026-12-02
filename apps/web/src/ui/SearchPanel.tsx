// 検索画面（CWF-DD-001 F-W05、F-W01）。検索条件、全件取得の実行と中止、進み具合、今回取得した結果の一覧。
import { WORKFLOW_PERIODS, WORKFLOW_SORTS, type WorkflowPeriod, type WorkflowSort } from "@cwf/shared";
import { type FormEvent, useId, useMemo, useState } from "react";
import { type CollectionResult, DEFAULT_MAX_ITEMS, MAX_MAX_ITEMS } from "../app/collection-runner.js";
import type { CollectionMode, SearchConditions, StopReason } from "../state/types.js";
import { FilterPanel, summaryOf } from "./FilterPanel.js";
import { ResultList, entryOfItem } from "./ResultList.js";
import { messageOf, useAppState, useCollectionProgress, useServices } from "./services.js";

const STOP_MESSAGES: Readonly<Record<StopReason, string>> = {
  COMPLETED: "取得が完了しました",
  MAX_ITEMS_REACHED: "上限件数に達したため、途中で止めました",
  EMPTY_PAGES_LIMIT: "結果のないページが続いたため、途中で止めました",
  CURSOR_LOOP: "同じページが繰り返されたため、途中で止めました",
  CANCELLED: "中止しました",
  ERROR: "エラーのため、途中で止めました",
};

const STATE_LABELS = {
  Idle: "待機中",
  Fetching: "取得中",
  Saving: "保存中",
  Finished: "完了",
  Failed: "失敗",
  Cancelled: "中止",
} as const;

function textOrUndefined(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function buildConditions(form: {
  readonly query: string;
  readonly baseModels: string;
  readonly sort: string;
  readonly period: string;
  readonly tag: string;
  readonly username: string;
  readonly nsfw: boolean;
}): SearchConditions {
  const baseModels = form.baseModels
    .split(",")
    .map((model) => model.trim())
    .filter((model) => model !== "");
  const sort = WORKFLOW_SORTS.find((candidate) => candidate === form.sort);
  const period = WORKFLOW_PERIODS.find((candidate) => candidate === form.period);
  return {
    query: textOrUndefined(form.query),
    baseModels: baseModels.length > 0 ? baseModels.slice(0, 10) : undefined,
    sort: sort as WorkflowSort | undefined,
    period: period as WorkflowPeriod | undefined,
    tag: textOrUndefined(form.tag),
    username: textOrUndefined(form.username),
    nsfw: form.nsfw,
  };
}

export function SearchPanel({
  selectedKey,
  onSelect,
}: {
  readonly selectedKey: string | null;
  readonly onSelect: (key: string) => void;
}) {
  const { runner } = useServices();
  const state = useAppState();
  const progress = useCollectionProgress();

  const [query, setQuery] = useState("");
  const [baseModels, setBaseModels] = useState("");
  const [sort, setSort] = useState("");
  const [period, setPeriod] = useState("");
  const [tag, setTag] = useState("");
  const [username, setUsername] = useState("");
  const [nsfw, setNsfw] = useState(false);
  const [mode, setMode] = useState<CollectionMode>("all");
  const [maxItems, setMaxItems] = useState(String(DEFAULT_MAX_ITEMS));
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [result, setResult] = useState<CollectionResult | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const running = progress.state !== "Idle";
  const formId = useId();

  const { summary, count } = summaryOf([
    query.trim() === "" ? null : `キーワード: ${query.trim()}`,
    baseModels.trim() === "" ? null : `ベースモデル: ${baseModels.trim()}`,
    sort === "" ? null : `並び順: ${sort}`,
    period === "" ? null : `期間: ${period}`,
    tag.trim() === "" ? null : `タグ: ${tag.trim()}`,
    username.trim() === "" ? null : `作者: ${username.trim()}`,
    mode === "onePage" ? "1ページだけ" : maxItems === String(DEFAULT_MAX_ITEMS) ? null : `上限 ${maxItems} 件`,
    nsfw ? "NSFW を含む" : null,
  ]);

  const fetchedEntries = useMemo(() => {
    if (startedAt === null) {
      return [];
    }
    return Object.entries(state.items)
      .filter(([, item]) => item.fetchedAt >= startedAt)
      .sort(([, a], [, b]) => b.stats.downloadCount - a.stats.downloadCount)
      .map(([key, item]) => entryOfItem(key, item, state.notes[key]?.favorite === true));
  }, [state.items, state.notes, startedAt]);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setResult(null);
    setFailure(null);
    setStartedAt(new Date().toISOString());
    try {
      const outcome = await runner.start({
        conditions: buildConditions({ query, baseModels, sort, period, tag, username, nsfw }),
        mode,
        maxItems: Number(maxItems),
      });
      setResult(outcome);
    } catch (error) {
      setFailure(messageOf(error));
    }
  };

  return (
    <section aria-labelledby="search-heading">
      <FilterPanel
        headingId="search-heading"
        heading="Civitai から取得"
        summary={summary}
        activeCount={count}
        collapsedActions={
          running ? (
            <button className="btn" type="button" onClick={() => runner.cancel()}>
              中止する
            </button>
          ) : (
            <button className="btn btn-primary" type="submit" form={formId}>
              取得する
            </button>
          )
        }
      >
        <form id={formId} className="form" onSubmit={onSubmit}>
          <div className="form-grid">
            <label>
              キーワード
              <input
                value={query}
                maxLength={200}
                placeholder="例: upscale, WAN2.1, Flux"
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <label>
              ベースモデル（カンマ区切り）
              <input
                value={baseModels}
                placeholder="例: SDXL 1.0, Flux.1 D"
                onChange={(event) => setBaseModels(event.target.value)}
              />
            </label>
          </div>

          <details className="advanced-filters">
            <summary>詳細条件（並び順・期間・タグ・作者・上限件数）</summary>
            <div className="form-grid">
              <label>
                並び順
                <select value={sort} onChange={(event) => setSort(event.target.value)}>
                  <option value="">指定しない</option>
                  {WORKFLOW_SORTS.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                期間
                <select value={period} onChange={(event) => setPeriod(event.target.value)}>
                  <option value="">指定しない</option>
                  {WORKFLOW_PERIODS.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                タグ
                <input value={tag} maxLength={64} onChange={(event) => setTag(event.target.value)} />
              </label>
              <label>
                作者
                <input value={username} maxLength={64} onChange={(event) => setUsername(event.target.value)} />
              </label>
              <label>
                上限件数
                <input
                  type="number"
                  min={1}
                  max={MAX_MAX_ITEMS}
                  value={maxItems}
                  disabled={mode !== "all"}
                  onChange={(event) => setMaxItems(event.target.value)}
                />
              </label>
            </div>
          </details>

          <div className="form-checks">
            <fieldset>
              <legend>取得する範囲</legend>
              <label>
                <input type="radio" name="mode" checked={mode === "all"} onChange={() => setMode("all")} />
                全件取得
              </label>
              <label>
                <input type="radio" name="mode" checked={mode === "onePage"} onChange={() => setMode("onePage")} />
                1ページだけ
              </label>
            </fieldset>
            <label className="inline">
              <input type="checkbox" checked={nsfw} onChange={(event) => setNsfw(event.target.checked)} />
              NSFW（成人向け）を含める
            </label>
          </div>

          <div className="actions">
            <button className="btn btn-primary" type="submit" disabled={running}>
              {running ? "取得中…" : "取得する"}
            </button>
            <button className="btn" type="button" disabled={!running} onClick={() => runner.cancel()}>
              中止する
            </button>
          </div>
        </form>
      </FilterPanel>

      <p className={running ? "status running" : "status"} aria-live="polite">
        {running
          ? `${STATE_LABELS[progress.state]}: ${progress.itemCount} 件 / ${progress.pageCount} ページ`
          : result === null
            ? ""
            : `${STOP_MESSAGES[result.stopReason]}（${result.itemCount} 件、${result.pageCount} ページ）`}
      </p>
      {result?.error ? <p className="error">{result.error.message}</p> : null}
      {failure === null ? null : <p className="error">{failure}</p>}

      {startedAt === null ? null : (
        <ResultList entries={fetchedEntries} selectedKey={selectedKey} onSelect={onSelect} />
      )}
    </section>
  );
}

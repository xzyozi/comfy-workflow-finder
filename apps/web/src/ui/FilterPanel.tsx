// 折りたたみ式の条件欄（CWF-DD-001 F-W05、docs/analysis/Civitai風カードUIフォーマット.md §3.3）。
import { type ReactNode, useId, useState } from "react";

export function FilterPanel({
  headingId,
  heading,
  summary,
  activeCount,
  collapsedActions,
  children,
}: {
  readonly headingId: string;
  readonly heading: string;
  /** 閉じている間に表示する、条件の要約。 */
  readonly summary: string;
  /** 指定されている条件の数。開閉ボタンに表示する。 */
  readonly activeCount: number;
  /** 閉じている間だけ表示する主操作（取得・中止など）。 */
  readonly collapsedActions?: ReactNode;
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  const bodyId = useId();

  return (
    <div className={open ? "filter-panel" : "filter-panel collapsed"}>
      <div className="filter-bar">
        <h2 id={headingId}>{heading}</h2>
        {open ? null : <span className="filter-summary">{summary}</span>}
        <span className="filter-bar-actions">
          {open ? null : collapsedActions}
          <button
            type="button"
            className="btn btn-ghost"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen((current) => !current)}
          >
            {open ? "▲ 条件を隠す" : `▼ 条件を表示${activeCount > 0 ? `（${activeCount}）` : ""}`}
          </button>
        </span>
      </div>
      <div id={bodyId} className="filter-body" hidden={!open}>
        {children}
      </div>
    </div>
  );
}

/** 要約の各部分をつなぐ。指定がなければ「条件なし」とする。 */
export function summaryOf(parts: readonly (string | null)[]): { readonly summary: string; readonly count: number } {
  const active = parts.filter((part): part is string => part !== null);
  return { summary: active.length > 0 ? active.join(" ・ ") : "条件なし", count: active.length };
}

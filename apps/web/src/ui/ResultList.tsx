// サムネイル付きの結果一覧（CWF-DD-001 F-W05）。
import type { SearchUnit } from "../app/search.js";
import type { ItemRecord } from "../state/types.js";

/** 一度に描画する件数の上限。件数が多い場合も表示を速く保つ。 */
export const RENDER_LIMIT = 200;

export interface ResultEntry {
  readonly key: string;
  readonly name: string;
  readonly creator: string | null;
  readonly downloadCount: number;
  readonly thumbnailUrl: string | null;
  readonly baseModels: readonly string[];
  readonly packs: readonly string[];
  readonly favorite: boolean;
  readonly nsfw: boolean;
}

export function entryOfItem(key: string, item: ItemRecord, favorite: boolean, packs: readonly string[] = []): ResultEntry {
  return {
    key,
    name: item.name,
    creator: item.creatorUsername,
    downloadCount: item.stats.downloadCount,
    thumbnailUrl: item.thumbnailUrl,
    baseModels: item.baseModels,
    packs,
    favorite,
    nsfw: item.nsfw === true,
  };
}

export function entryOfUnit(unit: SearchUnit, favorite: boolean): ResultEntry {
  if (unit.item !== null) {
    return entryOfItem(unit.key, unit.item, favorite, unit.packs);
  }
  const [document] = unit.documents;
  const name =
    document?.source.kind === "archive"
      ? document.source.entryPath
      : `画像 ${document?.source.kind === "image" ? document.source.civitaiImageId : ""} のワークフロー`;
  return {
    key: unit.key,
    name,
    creator: null,
    downloadCount: 0,
    thumbnailUrl: document?.source.kind === "image" ? document.source.imageUrl : null,
    baseModels: [],
    packs: unit.packs,
    favorite,
    nsfw: false,
  };
}

export function ResultList({
  entries,
  selectedKey,
  onSelect,
}: {
  readonly entries: readonly ResultEntry[];
  readonly selectedKey: string | null;
  readonly onSelect: (key: string) => void;
}) {
  if (entries.length === 0) {
    return <p className="empty">該当するものはありません。</p>;
  }
  const shown = entries.slice(0, RENDER_LIMIT);
  return (
    <>
      {entries.length > shown.length ? (
        <p className="note">
          {entries.length} 件のうち、先頭の {shown.length} 件を表示しています。条件で絞り込んでください。
        </p>
      ) : null}
      <ul className="results">
        {shown.map((entry) => (
          <li key={entry.key}>
            <button
              type="button"
              className={entry.key === selectedKey ? "result selected" : "result"}
              aria-pressed={entry.key === selectedKey}
              onClick={() => onSelect(entry.key)}
            >
              {entry.thumbnailUrl === null ? (
                <span className="thumb placeholder">画像なし</span>
              ) : (
                <img
                  className="thumb"
                  src={entry.thumbnailUrl}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  width={76}
                  height={76}
                />
              )}
              <span className="result-text">
                <span className="result-name">
                  {entry.favorite ? "★ " : ""}
                  {entry.nsfw ? <span className="badge badge-nsfw">[NSFW] </span> : null}
                  {entry.name}
                </span>
                <span className="result-meta">
                  {entry.creator ?? "作者不明"} ・ DL {entry.downloadCount.toLocaleString("ja-JP")}
                </span>
                {entry.baseModels.length > 0 || entry.packs.length > 0 ? (
                  <span className="tag-row">
                    {entry.baseModels.map((model) => (
                      <span key={model} className="badge badge-muted">
                        {model}
                      </span>
                    ))}
                    {entry.packs.slice(0, 3).map((pack) => (
                      <span key={pack} className="badge badge-ok">
                        {pack}
                      </span>
                    ))}
                  </span>
                ) : null}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

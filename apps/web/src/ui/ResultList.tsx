// サムネイル主体のカード一覧（CWF-DD-001 F-W05、docs/analysis/Civitai風カードUIフォーマット.md §3.3）。
import type { SearchUnit } from "../app/search.js";
import type { ItemRecord } from "../state/types.js";

/** 一度に描画する件数の上限。件数が多い場合も表示を速く保つ。 */
export const RENDER_LIMIT = 200;

/** カードに出すカスタムノードパックの数。残りは件数で示す。 */
const CARD_PACK_LIMIT = 2;

export interface ResultEntry {
  readonly key: string;
  readonly name: string;
  readonly creator: string | null;
  readonly downloadCount: number;
  readonly thumbsUpCount: number;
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
    thumbsUpCount: item.stats.thumbsUpCount,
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
    thumbsUpCount: 0,
    thumbnailUrl: document?.source.kind === "image" ? document.source.imageUrl : null,
    baseModels: [],
    packs: unit.packs,
    favorite,
    nsfw: false,
  };
}

const compactNumber = new Intl.NumberFormat("ja-JP", { notation: "compact", maximumFractionDigits: 1 });

/** カードのアクセシブルな名前。画面の表示順ではなく、読み上げで要点が伝わる順にする。 */
function labelOf(entry: ResultEntry): string {
  const prefix = `${entry.favorite ? "★ " : ""}${entry.nsfw ? "[NSFW] " : ""}`;
  const details = [entry.creator ?? "作者不明"];
  if (entry.downloadCount > 0) {
    details.push(`DL ${entry.downloadCount.toLocaleString("ja-JP")}`);
  }
  return `${prefix}${entry.name}（${details.join("、")}）`;
}

function Card({
  entry,
  selected,
  onSelect,
}: {
  readonly entry: ResultEntry;
  readonly selected: boolean;
  readonly onSelect: (key: string) => void;
}) {
  const [firstModel, ...otherModels] = entry.baseModels;
  const shownPacks = entry.packs.slice(0, CARD_PACK_LIMIT);
  const hiddenPackCount = entry.packs.length - shownPacks.length;

  return (
    <button
      type="button"
      className={selected ? "card selected" : "card"}
      aria-haspopup="dialog"
      aria-label={labelOf(entry)}
      onClick={() => onSelect(entry.key)}
    >
      {entry.thumbnailUrl === null ? (
        <span className="card-noimage">画像なし</span>
      ) : (
        <img className="card-image" src={entry.thumbnailUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
      )}
      <span className="card-header">
        <span className="chip-row">
          {firstModel === undefined ? null : (
            <span className="chip">
              {firstModel}
              {otherModels.length > 0 ? ` +${otherModels.length}` : ""}
            </span>
          )}
          {entry.nsfw ? <span className="chip chip-nsfw">NSFW</span> : null}
        </span>
        {entry.favorite ? (
          <span className="chip chip-favorite" title="お気に入り">
            ★
          </span>
        ) : null}
      </span>
      <span className="card-footer">
        <span className="creator-pill">{entry.creator ?? "作者不明"}</span>
        <span className="card-title">{entry.name}</span>
        {shownPacks.length > 0 ? (
          <span className="chip-row">
            {shownPacks.map((pack) => (
              <span key={pack} className="chip chip-pack">
                {pack}
              </span>
            ))}
            {hiddenPackCount > 0 ? <span className="chip">+{hiddenPackCount}</span> : null}
          </span>
        ) : null}
        {entry.downloadCount > 0 || entry.thumbsUpCount > 0 ? (
          <span className="chip-row">
            {entry.downloadCount > 0 ? (
              <span className="chip" title={`ダウンロード ${entry.downloadCount.toLocaleString("ja-JP")}`}>
                ⬇ {compactNumber.format(entry.downloadCount)}
              </span>
            ) : null}
            {entry.thumbsUpCount > 0 ? (
              <span className="chip" title={`高評価 ${entry.thumbsUpCount.toLocaleString("ja-JP")}`}>
                👍 {compactNumber.format(entry.thumbsUpCount)}
              </span>
            ) : null}
          </span>
        ) : null}
      </span>
    </button>
  );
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
            <Card entry={entry} selected={entry.key === selectedKey} onSelect={onSelect} />
          </li>
        ))}
      </ul>
    </>
  );
}

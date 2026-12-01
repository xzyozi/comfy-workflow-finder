// 詳細画面（CWF-DD-001 F-W05、F-W07）。概要・利用条件・依存関係・ワークフロー JSON の操作。
import { useEffect, useState } from "react";
import { attachArchiveWorkflows, attachImageWorkflows } from "../app/attach.js";
import type { DocumentRecord, ItemRecord, NoteRecord } from "../state/types.js";
import { SafeHtml } from "./SafeHtml.js";
import { copyText, formatJson, jsonFileName, saveTextFile } from "./files.js";
import { messageOf, useAppState, useServices } from "./services.js";

const CATEGORY_LABELS = { core: "標準", custom: "カスタム", unknown: "パック不明" } as const;
const CATEGORY_BADGE = { core: "badge badge-muted", custom: "badge badge-ok", unknown: "badge badge-warn" } as const;

function licenseText(item: ItemRecord): { commercial: string; derivatives: string } {
  const { allowCommercialUse, allowDerivatives } = item.license;
  const commercial =
    allowCommercialUse.length === 0 || allowCommercialUse.includes("None") ? "不可または不明" : allowCommercialUse.join(", ");
  const derivatives = allowDerivatives === null ? "不明" : allowDerivatives ? "可" : "不可";
  return { commercial, derivatives };
}

function sourceText(document: DocumentRecord): string {
  if (document.source.kind === "image") {
    return `画像 ${document.source.civitaiImageId} のメタデータ`;
  }
  return `配布 zip（ファイル ${document.source.fileId}）の ${document.source.entryPath}`;
}

function ItemInfo({ item }: { readonly item: ItemRecord }) {
  const license = licenseText(item);
  return (
    <div className="item-info">
      {item.thumbnailUrl === null ? null : (
        <img
          className="hero"
          src={item.thumbnailUrl}
          alt={item.name}
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      )}
      <dl className="meta-grid">
        <dt>作者</dt>
        <dd>{item.creatorUsername ?? "不明"}</dd>
        <dt>DL・評価</dt>
        <dd>
          {item.stats.downloadCount.toLocaleString("ja-JP")} ・ 👍 {item.stats.thumbsUpCount.toLocaleString("ja-JP")}
        </dd>
        <dt>ベースモデル</dt>
        <dd>{item.baseModels.length > 0 ? item.baseModels.join(", ") : "不明"}</dd>
        <dt>タグ</dt>
        <dd>
          {item.tags.length > 0 ? (
            <span className="tag-row">
              {item.tags.map((tag) => (
                <span key={tag} className="badge badge-muted">
                  {tag}
                </span>
              ))}
            </span>
          ) : (
            "なし"
          )}
        </dd>
        <dt>商用利用</dt>
        <dd>{license.commercial}</dd>
        <dt>改変</dt>
        <dd>{license.derivatives}</dd>
        <dt>元ページ</dt>
        <dd>
          <a href={item.pageUrl} target="_blank" rel="noopener noreferrer">
            Civitai で開く
          </a>
        </dd>
      </dl>
      {item.descriptionHtml === null ? null : <SafeHtml html={item.descriptionHtml} />}
    </div>
  );
}

function VersionActions({ itemKey, item }: { readonly itemKey: string; readonly item: ItemRecord }) {
  const { api, store } = useServices();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [imageCursors, setImageCursors] = useState<Readonly<Record<number, string>>>({});
  const [includeNsfwImages, setIncludeNsfwImages] = useState(item.nsfw === true);

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await action());
    } catch (error) {
      setMessage(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

  const fromImages = (modelVersionId: number) =>
    run(async () => {
      const { response, attachedCount } = await attachImageWorkflows(api, store, {
        modelVersionId,
        nsfw: includeNsfwImages,
        cursor: imageCursors[modelVersionId],
        limit: 100,
      });
      const { nextCursor } = response;
      setImageCursors((current) => {
        const { [modelVersionId]: _done, ...rest } = current;
        return nextCursor === null ? rest : { ...rest, [modelVersionId]: nextCursor };
      });
      const { fetched, withMeta, withComfy, invalidComfy } = response.counts;
      return `${attachedCount} 件のワークフローを追加しました（画像 ${fetched} 件、meta あり ${withMeta} 件、meta.comfy あり ${withComfy} 件、壊れたもの ${invalidComfy} 件）`;
    });

  const fromArchive = (modelVersionId: number, fileId: number) =>
    run(async () => {
      const { inspection, attachedCount } = await attachArchiveWorkflows(api, store, {
        itemKey,
        modelVersionId,
        fileId,
      });
      return `${attachedCount} 件のワークフローを追加しました（エントリ ${inspection.entries.length} 件、拒否 ${inspection.rejectedEntries.length} 件、解析できない JSON ${inspection.invalidJsonCount} 件）`;
    });

  return (
    <div className="versions">
      <h3>バージョンと配布ファイル</h3>
      <label className="inline">
        <input
          type="checkbox"
          checked={includeNsfwImages}
          onChange={(event) => setIncludeNsfwImages(event.target.checked)}
        />
        画像取得時に NSFW（成人向け）を含める
      </label>
      {item.versions.length === 0 ? <p className="empty">バージョンの情報がありません。</p> : null}
      {item.versions.map((version) => (
        <div className="version" key={version.modelVersionId}>
          <p className="version-title">
            {version.name}（{version.baseModel ?? "ベースモデル不明"}）
          </p>
          <div className="actions">
            <button className="btn" type="button" disabled={busy} onClick={() => fromImages(version.modelVersionId)}>
              {imageCursors[version.modelVersionId] === undefined ? "画像からワークフローを取り出す" : "画像の続きを取得する"}
            </button>
          </div>
          <ul className="file-list">
            {version.files.map((file) => (
              <li className="file-row" key={file.fileId}>
                <span>
                  {file.name}
                  {file.sizeBytes === null ? "" : `（${Math.ceil(file.sizeBytes / 1024).toLocaleString("ja-JP")} KB）`}
                </span>
                {file.isZip ? (
                  <button
                    className="btn"
                    type="button"
                    disabled={busy}
                    onClick={() => fromArchive(version.modelVersionId, file.fileId)}
                  >
                    zip の中身を確認する
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {busy ? <p className="status running">取得中です…</p> : null}
      {message === null ? null : (
        <p className="status" aria-live="polite">
          {message}
        </p>
      )}
    </div>
  );
}

function DocumentView({ document, title }: { readonly document: DocumentRecord; readonly title: string }) {
  const [message, setMessage] = useState<string | null>(null);
  const json = document.uiWorkflow ?? document.apiPrompt;
  const isUi = document.uiWorkflow !== null;
  const { nodes, packs, models } = document.dependencies;
  const fileName = jsonFileName(`${title}-${document.docId}`);

  const copy = async () => {
    try {
      await copyText(formatJson(json));
      setMessage("コピーしました");
    } catch (error) {
      setMessage(messageOf(error));
    }
  };

  return (
    <article className="document">
      <h4>{sourceText(document)}</h4>
      <p>
        <span className={isUi ? "badge badge-ok" : "badge badge-warn"}>
          {isUi ? "画面用形式（ComfyUI にそのまま読み込める）" : "実行用形式（ComfyUI の画面には直接読み込めない）"}
        </span>
      </p>
      <div className="actions">
        <button className="btn" type="button" onClick={copy}>
          JSON をコピー
        </button>
        <button className="btn btn-primary" type="button" onClick={() => saveTextFile(fileName, formatJson(json))}>
          JSON を保存
        </button>
      </div>
      {message === null ? null : <p className="status">{message}</p>}
      <p>カスタムノードパック: {packs.length > 0 ? packs.join(", ") : "なし"}</p>
      <table>
        <caption>ノード</caption>
        <thead>
          <tr>
            <th scope="col">種類</th>
            <th scope="col">パック</th>
            <th scope="col">区分</th>
            <th scope="col">数</th>
          </tr>
        </thead>
        <tbody>
          {nodes.map((node) => (
            <tr key={node.classType}>
              <td>{node.classType}</td>
              <td>{node.packId ?? "パック不明"}</td>
              <td>
                <span className={CATEGORY_BADGE[node.category]}>{CATEGORY_LABELS[node.category]}</span>
              </td>
              <td>{node.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>モデル: {models.length > 0 ? models.map((model) => model.fileName).join(", ") : "なし"}</p>
    </article>
  );
}

function NoteEditor({ targetKey, note }: { readonly targetKey: string; readonly note: NoteRecord | undefined }) {
  const { store } = useServices();
  const savedMemo = note?.memo ?? "";
  const [memo, setMemo] = useState(savedMemo);
  const [message, setMessage] = useState<string | null>(null);

  // 表示する対象や保存済みのメモが変わったら、編集中の内容を合わせる。
  useEffect(() => {
    setMemo(savedMemo);
  }, [savedMemo]);

  const run = async (action: () => Promise<unknown>, done: string) => {
    try {
      await action();
      setMessage(done);
    } catch (error) {
      setMessage(messageOf(error));
    }
  };

  const favorite = note?.favorite === true;
  return (
    <div className="note-editor">
      <div className="actions">
        <button
          className="btn"
          type="button"
          aria-pressed={favorite}
          onClick={() => run(() => store.setFavorite(targetKey, !favorite), favorite ? "お気に入りから外しました" : "お気に入りに追加しました")}
        >
          {favorite ? "★ お気に入りから外す" : "☆ お気に入りに追加"}
        </button>
      </div>
      <label>
        メモ
        <textarea value={memo} maxLength={10_000} rows={3} onChange={(event) => setMemo(event.target.value)} />
      </label>
      <div className="actions">
        <button className="btn" type="button" onClick={() => run(() => store.setMemo(targetKey, memo), "メモを保存しました")}>
          メモを保存
        </button>
      </div>
      {message === null ? null : <p className="status">{message}</p>}
    </div>
  );
}

export function DetailPanel({ unitKey, onClose }: { readonly unitKey: string; readonly onClose: () => void }) {
  const state = useAppState();
  const isModel = unitKey.startsWith("model:");
  const item = isModel ? state.items[unitKey] : undefined;
  const documents = isModel
    ? Object.values(state.documents).filter((document) => document.itemKey === unitKey)
    : [state.documents[unitKey.slice("doc:".length)]].filter((document): document is DocumentRecord => document !== undefined);
  const title = item?.name ?? documents[0]?.docId ?? unitKey;

  if (item === undefined && documents.length === 0) {
    return (
      <section className="detail-body">
        <p className="empty">選んだ項目が見つかりません。</p>
        <button className="btn" type="button" onClick={onClose}>
          閉じる
        </button>
      </section>
    );
  }

  return (
    <section className="detail-body" aria-labelledby="detail-heading">
      <div className="detail-header">
        <h2 id="detail-heading">
          {item?.nsfw === true ? <span className="badge badge-nsfw">[NSFW] </span> : null}
          {title}
        </h2>
        <button className="btn" type="button" onClick={onClose}>
          閉じる
        </button>
      </div>
      {/* 対象が変わったら、編集中のメモや取得の続きの位置を引き継がない。 */}
      <NoteEditor key={`note-${unitKey}`} targetKey={unitKey} note={state.notes[unitKey]} />
      {item === undefined ? null : <ItemInfo item={item} />}
      {item === undefined ? null : <VersionActions key={`versions-${unitKey}`} itemKey={unitKey} item={item} />}
      <h3>ワークフロー（{documents.length} 件）</h3>
      {documents.length === 0 ? (
        <p className="empty">まだありません。上のボタンから画像または zip を読み込んでください。</p>
      ) : (
        documents.map((document) => <DocumentView key={document.docId} document={document} title={title} />)
      )}
    </section>
  );
}

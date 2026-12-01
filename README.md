# comfy-workflow-finder

Civitai に公開されている ComfyUI ワークフローを検索・収集し、ワークフロー JSON と、その実行に必要なカスタムノードとモデルを一覧で確認するツールです。

- 要件: [Issue #7](https://github.com/xzyozi/comfy-workflow-finder/issues/7) とその子 Issue
- 設計: `docs/design/`（基本設計 CWF-BD-001、API 仕様 CWF-IF-001、詳細設計 CWF-DD-001、データ構造 CWF-DS-001）
- 環境と品質ゲート: `docs/setup/CWF-ENV-001_環境・開発基盤仕様書.md`

## 構成

| パス                   | 内容                                                                                                                                         |
| :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared`      | 共有定義。`meta.comfy` の解析、形式の判定、依存関係の抽出                                                                                    |
| `apps/server`          | 中継サーバー。Civitai API への通信を中継し、ビルド済みの UI を配信する                                                                       |
| `apps/web`             | ブラウザ UI（React と Vite）。画面（`ui`）、状態管理（`state`）、取得・検索・書き出し（`app`）、起動処理（`bootstrap`）、E2E テスト（`e2e`） |
| `libs/control-sync-ui` | 状態管理と保存に使うライブラリ。ビルド時に取得する（コミットしない）                                                                         |
| `scripts/`             | 取得スクリプトと依存方向の検査                                                                                                               |

## 開発の手順

Node.js 20 以上と Git が必要です。

```bash
npm run setup:csu   # control-sync-ui を固定した版で取得してビルドする
npm install
npm run check:deps  # 依存方向の検査
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium   # 初回だけ
npm run test:e2e                  # 模擬の Civitai を使う E2E テスト（ビルド後に実行）
```

## 中継サーバーの起動

ビルド後、設定を環境変数で与えて起動します。見本は `.env.example` です。既定では `127.0.0.1:8787` だけで待ち受けます。

```bash
cp .env.example .env   # 必要な値だけを書き換える。.env はコミットしない
node --env-file=.env apps/server/dist/main.js
```

`control-sync-ui` は Git サブモジュールにしていません。このリポジトリと `control-sync-ui` はコミットのハッシュ形式（SHA-256 と SHA-1）が異なるためです。取得する版は `scripts/fetch-control-sync-ui.mjs` で固定しています。

## ドキュメント検証

`docs/` とルートの README は、次のコマンドで検証できます（Python 3）。

```bash
python .github/scripts/validate_docs.py docs README.md
```

Mermaid 図の検証には Node.js が必要です。

```bash
node .github/scripts/validateMermaidMarkdown.mjs --all
```

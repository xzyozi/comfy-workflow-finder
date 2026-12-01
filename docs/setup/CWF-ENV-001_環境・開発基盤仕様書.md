---
title: "環境・開発基盤仕様書"
document_type: "environment_specification"
document_number: "CWF-ENV-001"
document_role: "normative"
ssot_scope: "environment"
status: "draft"
version: "0.7"
created_at: "2026-12-01"
updated_at: "2026-12-01"
author: "xzyozi"
owner: "xzyozi"
purpose: "ComfyUI ワークフロー検索ツール v0.1 の開発・検証・実行環境、品質ゲート、設定と秘密情報の扱いを定めるため"
related_documents:
  - "ドキュメントガバナンス（相対パス: ../README.md）"
  - "CWF-BD-001 基本設計書（相対パス: ../design/CWF-BD-001_基本設計書.md）"
  - "CWF-DD-001 詳細設計書（相対パス: ../design/CWF-DD-001_詳細設計書.md）"
  - "Git Flow 運用規約（相対パス: ./git_flow_and_branch_policy.md）"
  - "ドキュメント検証（相対パス: ./doc_validation.md）"
  - "Mermaid の CI 検証（相対パス: ./mermaid_ci_validation.md）"
  - "リポジトリ共通の検査（相対パス: ./repo_hygiene.md）"
---

# 環境・開発基盤仕様書
**開発 PC では編集だけを行い、ビルドと検証は GitHub Actions と検証サーバーで行う構成**

---

## 1. 目的・対象範囲

- **目的**: 開発・検証・実行に使う環境と、変更を受け入れるための品質ゲートを定める。
- **対象環境**: 開発 PC、GitHub Actions、検証サーバー、実行環境（中継サーバーとブラウザ）。
- **対象範囲**: Node.js と npm workspaces、`control-sync-ui` の取得、CI のワークフロー、設定と秘密情報。
- **対象外**: 外部公開する場合の環境（未決事項 #19 で決める）。方式 A の同期サーバーの環境。

## 2. ハード要件・制約

- **必須プラットフォーム**: 中継サーバーは Node.js 20 以上（CN-01）。ブラウザは IndexedDB と Web Locks API を使える Chromium 系の最新版。
- **開発 PC の制約**: 開発 PC には Node.js を置かない（CN-06）。開発 PC ではソースと文書の編集、Git 操作、Python による文書検証（`validate_docs.py`）だけを行う。
- **ネットワーク・アクセス制約**: 中継サーバーは Civitai（`https://civitai.com` と配布用ホスト）へ HTTPS で通信できる必要がある。通常の CI は Civitai へ通信しない（NFR-06）。
- **その他の制約**: リポジトリは公開リポジトリであり、取得したデータと秘密情報を含めない（NFR-02、NFR-04）。

## 3. 環境概要

| 環境           | 用途                                                                                    | プラットフォーム / 実行方式             | 所有者 | 更新・廃止方針                           |
| :------------- | :-------------------------------------------------------------------------------------- | :-------------------------------------- | :----- | :--------------------------------------- |
| 開発 PC        | 編集、Git 操作、文書検証                                                                | Windows。Node.js なし、Python 3.12 あり | xzyozi | 現状維持                                 |
| GitHub Actions | 品質ゲート QG-001〜QG-007、QG-009〜QG-011 の実行                                        | `ubuntu-latest`                         | xzyozi | ワークフローの変更は Pull Request で行う |
| 検証サーバー   | E2E の手動確認、実 API テスト（QG-008）、NFR-05 の確認、保存量の測定（CWF-DS-001 §4.2） | 利用者が用意する Linux。Node.js 20 以上 | xzyozi | 外部へ公開しない（#19 が決まるまで）     |
| 実行環境       | 中継サーバーの起動とブラウザでの利用                                                    | 検証サーバーと同じ                      | xzyozi | 同上                                     |

## 4. 適用する環境要素

### 4.1 言語・ランタイム・実行基盤

- 言語は TypeScript とする。`strict` を有効にする。
- Node.js は 20 以上とする。CI は Node.js 20 系で実行し、ルートの `package.json` の `engines` に下限を書く。
- モジュール形式は ES Modules（`"type": "module"`）とする。

### 4.2 ツールチェーン・依存関係

| 用途           | ツール                                | 備考                                                                                                                                  |
| :------------- | :------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------ |
| パッケージ管理 | npm workspaces、`package-lock.json`   | `apps/server`、`apps/web`、`packages/shared`、`libs/control-sync-ui/packages/core`、`libs/control-sync-ui/packages/storage-indexeddb` |
| lint・整形     | Biome                                 | `control-sync-ui` に合わせる                                                                                                          |
| 型検査         | `tsc`                                 |                                                                                                                                       |
| 単体テスト     | Vitest                                |                                                                                                                                       |
| E2E テスト     | Playwright（Chromium）                |                                                                                                                                       |
| UI             | React、Vite                           | CWF-BD-001 §1.2 #6                                                                                                                    |
| HTML の無害化  | DOMPurify                             | CWF-DD-001 F-W05                                                                                                                      |
| zip の読み取り | fflate                                | CWF-DD-001 F-S03                                                                                                                      |
| 状態管理・保存 | `@csu/core`、`@csu/storage-indexeddb` | `libs/control-sync-ui` にビルド時に取得する。タグ `v0.2.1`（CN-02）                                                                   |

- 新しい依存の追加は、目的と代替案を Pull Request に書く。中継サーバーの HTTP 処理は Node.js 標準の `node:http` で書き、Web フレームワークを入れない（CWF-DD-001 F-S01）。
- `control-sync-ui` は Git サブモジュールにしない。本リポジトリのコミットのハッシュは SHA-256 形式、`control-sync-ui` は SHA-1 形式で、Git はハッシュ形式の異なるリポジトリをサブモジュールにできないためである。
- 代わりに `npm run setup:csu` で取得とビルドを行う。このスクリプトは、`scripts/fetch-control-sync-ui.mjs` に書いたタグを `libs/control-sync-ui` へ clone し、そのコミットが同じファイルに書いたコミット ID と一致することを確かめる。一致しなければ取得したものを削除して失敗する。続けて、取得したフォルダの中で `npm ci` と `npm run build` を行う。`libs/control-sync-ui/` は `.gitignore` に含める。
- 親からの参照は、同リポジトリの統合手順書の方法 A（npm workspaces 併用）に従う。ワークスペースには、使うパッケージ（`core`、`storage-indexeddb`）だけを加える。加えるのは、ブラウザの実装（`apps/web`）を作るときとする。

### 4.3 ビルド・パッケージング・配布

- `npm run build` で、`control-sync-ui` → `packages/shared` → `apps/web` → `apps/server` の順にビルドする。
- 中継サーバーは `apps/web` のビルド結果を静的ファイルとして配信する（CWF-BD-001 §3.1）。
- v0.1 は配布用のパッケージやコンテナを作らない。検証サーバーではリポジトリを clone してビルドする。

### 4.4 CI/CD・品質ゲート

`main` への Pull Request で QG-001〜QG-007 と QG-009〜QG-011 を実行し、すべて成功することを受け入れの条件とする（NFR-06）。v0.1 は `develop` ブランチを置かない（#7 OP-12）。

| ゲートID | 検証種別             | 実行コマンドまたはワークフロー                                                  | 適用条件                                            | 合格基準                                                                                                                                                                  |
| :------- | :------------------- | :------------------------------------------------------------------------------ | :-------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| QG-001   | lint・整形           | `npm run lint`（Biome）                                                         | `package.json` がある場合。Pull Request ごと        | 違反ゼロ                                                                                                                                                                  |
| QG-002   | 型検査               | `npm run typecheck`                                                             | 同上                                                | エラーゼロ                                                                                                                                                                |
| QG-003   | 単体テスト           | `npm test`（Vitest）                                                            | 同上                                                | 全件成功。Civitai へ通信しない                                                                                                                                            |
| QG-004   | ビルド               | `npm run build`                                                                 | 同上                                                | 成功                                                                                                                                                                      |
| QG-005   | E2E テスト           | `npm run test:e2e`（Playwright、Chromium）                                      | 同上。中継サーバーは模擬の Civitai に接続する       | 全件成功（CWF-DD-001 TR-16、TR-21、TR-22、TR-24 を含む）                                                                                                                  |
| QG-006   | 依存検査             | `npm run check:deps`                                                            | 同上                                                | `apps/web/src/ui` と `apps/web/src/state` が、`apps/web/src/sync`、`@csu/transport-http`、`@csu/relay`、および `@csu/core` の `SyncEngine` を import していない（NFR-08） |
| QG-007   | 文書検証             | `validate-docs.yml`（`validate_docs.py`）                                       | `docs/` または `README.md` の変更時                 | エラーゼロ                                                                                                                                                                |
| QG-008   | 実 API テスト        | `npm run test:live`（`workflow_dispatch` で手動起動、または検証サーバーで実行） | 手動で起動したときだけ。Pull Request の条件にしない | 全件成功。結果を #18、#20 に記録する                                                                                                                                      |
| QG-009   | Mermaid の検証       | `validate-mermaid.yml`                                                          | `docs/` または `README.md` の変更時                 | 変更した図の構文とレンダリングが成功                                                                                                                                      |
| QG-010   | リポジトリ共通の検査 | `repo-hygiene.yml`（actionlint、CRLF の検出）                                   | Pull Request ごと                                   | 違反ゼロ（NFR-07）                                                                                                                                                        |
| QG-011   | 空白の検査           | `git diff --check`（Pull Request の差分）                                       | Pull Request ごと                                   | 違反ゼロ（NFR-07）                                                                                                                                                        |

- QG-001〜QG-004 と QG-006 は `ci-typescript.yml` で実行する。親のインストールの前に `npm run setup:csu`（§4.2）を実行する。
- QG-005 は `ci-typescript.yml` で、ビルドの後に Playwright の Chromium をインストールしてから実行する。`apps/web/e2e/serve.mjs` が模擬の Civitai（127.0.0.1:18788）とビルド済みの中継サーバー・UI（127.0.0.1:18787）を起動する。
- QG-008 のワークフローは、リポジトリのシークレット `CIVITAI_API_TOKEN` を使える場合だけトークンを渡す。トークンがなくても公開範囲のテストは実行できるようにする。
- QG-011 は `repo-hygiene.yml` の `whitespace` ジョブで、Pull Request のベースとの差分に対して実行する。

### 4.5 設定・秘密情報

中継サーバーの設定は環境変数で与える。起動時に検証し、不正な値があれば起動しない。既定値の正本は CWF-DD-001 §1.3（確定値）と本表とする。

| 環境変数                      | 必須  | 既定値                | 内容                                                                                                                                                |
| :---------------------------- | :---: | :-------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HOST`                        | 任意  | `127.0.0.1`           | 待ち受けアドレス（NFR-05）。`0.0.0.0` などに変える場合は #19 を決めてから                                                                           |
| `PORT`                        | 任意  | `8787`                | 待ち受けポート                                                                                                                                      |
| `CIVITAI_API_TOKEN`           | 任意  | なし                  | Civitai API トークン（秘密情報）                                                                                                                    |
| `CIVITAI_BASE_URL`            | 任意  | `https://civitai.com` | Civitai API の基点。テストでは模擬サーバーを指す                                                                                                    |
| `CIVITAI_BROWSING_LEVEL`      | 任意  | `1`                   | 表示水準の既定値（1〜31）。`1` 以下で IF-101 は `nsfw=false`、2 以上で `nsfw=true`、IF-102 にはこの値を `browsingLevel` として送る。UI から `nsfw` 指定がある場合はそちらを優先する |
| `CIVITAI_REQUEST_INTERVAL_MS` | 任意  | `1000`                | リクエスト間隔                                                                                                                                      |
| `CIVITAI_TIMEOUT_MS`          | 任意  | `30000`               | 1回の通信のタイムアウト                                                                                                                             |
| `CIVITAI_MAX_RETRIES`         | 任意  | `3`                   | 再試行回数                                                                                                                                          |
| `CIVITAI_DOWNLOAD_HOSTS`      | 任意  | `civitai.com,.civitai.com,.r2.cloudflarestorage.com` | 配布 zip の取得を許すホスト（カンマ区切り。前に `.` を付けるとサブドメインを含む）                                                                                                                               |
| `ARCHIVE_MAX_BYTES`           | 任意  | `52428800`            | zip の上限サイズ                                                                                                                                    |
| `SYNC_MODE`                   | 任意  | `local`               | 同期方式。v0.1 は `local` だけを受け付ける。UI のビルド時にも同じ値を使う                                                                           |

- 秘密情報は `CIVITAI_API_TOKEN` だけである。値はリポジトリ、ログ、ブラウザへの応答に含めない（NFR-02）。
- 検証サーバーでは `.env` ファイルに書き、`node --env-file=.env` で読み込んでよい。`.env` は `.gitignore` に含まれている。
- `.gitignore` に `data/` を含める（NFR-04）。値を持たない見本として `.env.example` を置く。

### 4.6 再現性・サプライチェーン

- 依存は `package-lock.json` で固定し、CI は `npm ci` でインストールする。
- `control-sync-ui` はタグ `v0.2.1` のコミット `86d9c3705872d7c04602d63423399d19d88eaca5` に固定する。取得するたびにコミット ID を照合するため、タグが付け替えられた場合は取得が失敗する。更新は Pull Request で `scripts/fetch-control-sync-ui.mjs` のタグとコミット ID を変えて行い、同リポジトリのリリースノートで互換性を確認する。
- 新しく公開された版をすぐに取り込まないよう、npm の `min-release-age`（3日）を使う環境でインストールする。Dependabot（`.github/dependabot.yml`）の更新も同じ考え方で扱う。

## 5. 検証方法

| 確認項目                   | 確認方法                                                      | 合格条件                                        | 証跡                        |
| :------------------------- | :------------------------------------------------------------ | :---------------------------------------------- | :-------------------------- |
| 品質ゲート                 | `main` への Pull Request の GitHub Actions                    | QG-001〜QG-007、QG-009〜QG-011 が成功           | Pull Request のチェック結果 |
| 待ち受けアドレス（NFR-05） | 検証サーバーで既定設定のまま起動し、別のホストから接続する    | 接続できない                                    | 検証時の記録                |
| 実 API の仕様（#18、#20）  | QG-008                                                        | 全件成功。確定値と `browsingLevel`/`nsfw` を確認できる | #18、#20 への記録（確定済み） |
| 秘密情報（NFR-02）         | `.gitignore` の確認と、ログ・応答のテスト（CWF-DD-001 TR-09） | `.env` が無視され、テストが成功                 | QG-003 の結果               |

## 6. 例外・適用差異

| ID     | 対象    | 標準との差異                                                     | 理由・制約 | 影響                                           | 代替対応                                | 解除条件                                |
| :----- | :------ | :--------------------------------------------------------------- | :--------- | :--------------------------------------------- | :-------------------------------------- | :-------------------------------------- |
| EX-001 | 開発 PC | Node.js を使う検証（QG-001〜QG-006、QG-009）を開発 PC で行わない | CN-06      | 開発 PC では Mermaid の図とコードを検証できない | GitHub Actions と検証サーバーで検証する | 開発 PC に Node.js を置く方針になった場合 |

## 7. 関連文書

- **構築手順**: 未作成。実装の開始時に、検証サーバーでの構築手順を `docs/setup/` に作る。
- **設計書**: [CWF-BD-001](../design/CWF-BD-001_基本設計書.md)、[CWF-DD-001](../design/CWF-DD-001_詳細設計書.md)
- **ブランチ運用**: [Git Flow 運用規約](./git_flow_and_branch_policy.md)。v0.1 は `develop` を置かない（#7 OP-12）。

## 8. 作成完了チェック

- [x] `document_role`、`ssot_scope`、`status`、`owner`をFrontmatterへ設定した。
- [x] 目的、対象範囲、対象外、ハード要件・制約を記載した。
- [x] 必要な環境要素だけを選択し、不要な項目を無理に追加していない。
- [x] 品質ゲートを採用する場合は、ゲートID・実行方法・適用条件・合格基準を4.4に記載した。
- [x] 検証方法と合格条件を記載した。
- [x] 標準から外れる場合は、理由・影響・代替対応・解除条件を記録した。
- [ ] セットアップ手順書、設計書、運用・テスト文書への参照を設定した。（構築手順書と、テスト計画・結果報告書は未作成）
- [x] 秘密情報や利用者固有の認証情報を記載していない。

## 9. 改訂履歴 (Change Log)

| 版数    | 改訂日     | 変更者 | 変更内容・変更理由 (Why)                                                                                                                                                                                                                                           |
| :------ | :--------- | :----- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rev.0.1 | 2026-12-01 | xzyozi | 新規作成。#15 の NFR-06、NFR-07 と CN-01、CN-06 をもとに初版を作成                                                                                                                                                                                                 |
| Rev.0.2 | 2026-12-01 | xzyozi | control-sync-ui をサブモジュールからビルド時の取得に変更（§4.2、§4.6）。ハッシュ形式の違いでサブモジュールにできないため。CI の追加内容（§4.4）を実装に合わせて更新し、Python のテンプレートの削除に伴い旧 EX-002 を除き、ロックファイルがない状態を EX-002 とした |
| Rev.0.3 | 2026-12-01 | xzyozi | QG-005（E2E）を CI に追加したことに合わせて §4.4 を更新                                                                                                                                                                                                            |
| Rev.0.4 | 2026-12-01 | xzyozi | IF-101 の `nsfw` 切り替えに伴い §4.5 の `CIVITAI_BROWSING_LEVEL` の説明を更新                                                                                                                                                                                     |
| Rev.0.5 | 2026-12-01 | xzyozi | `package-lock.json` の追加に伴い §6 の EX-002 を削除（#26）                                                                                                                                                                                                       |
| Rev.0.6 | 2026-12-01 | xzyozi | 実 API テスト（QG-008）の結果に合わせて `CIVITAI_DOWNLOAD_HOSTS` の既定値を更新（#27）                                                                                                                                                                            |
| Rev.0.7 | 2026-12-01 | xzyozi | #18・#20 の確定に合わせて §4.5・§5 の記述を更新                                                                                                                                                                                                                     |

---
name: issue-implementation
description: >-
  nai-tagdeck で「#123を実装して」「impl #123」など、コード変更を伴う実装・修正依頼に使う。
  Issue 確認から worktree 実装、PR 作成、レビュー（Codex CLI 優先、不可なら `@codex review`）と指摘対応ループ、リモート CI の Green 確認まで進める。
  Issue 番号のない実装依頼にも適用する。
---

# Issue の実装

## 完了条件

- 対象 Issue の実装とローカル確認が完了し、適切なベース宛ての PR がある
- レビュー（Codex CLI / `@codex review`）の要対応指摘が解消し、最新の `head`・`base`・マージベースでレビュー済みである
- 最新コミットに対するリモート CI（`.github/workflows/ci.yml` の `check` ジョブ）が完了し Green である

## 1. 着手から PR 作成

1. **Issue 確認**
   - 対象 Issue を開き、対応範囲・完了条件を確認する
   - Issue が未特定、または判断に必要な情報が不足している場合はユーザーに確認する（確認前にコード変更しない）
2. **worktree 作成**
   - `git fetch` でベースのリモート参照を更新し、Issue 専用の worktree とブランチを作る（例：`git worktree add -b issue/123 worktrees.local/issue-123 origin/main`）
   - 既存 worktree があれば再利用し、以降の作業はその中で行う
   - 相対パスオプション：
     - Windows・WSL 両方で Git 2.48+ を確認できる：`--relative-paths`
     - 上記以外で作成側が Git 2.48+：`--no-relative-paths`（`extensions.relativeWorktrees` の自動有効化防止）
3. **実装とローカル確認**
   - `AGENTS.md` に沿って実装・検証し、実行コマンド・結果・未確認項目を記録する
4. **push と PR 作成**
   - コミットを push し、worktree の起点ブランチを `--base` に明示して PR を作成する（更新時もベース一致を確認）
   - 実装時の確認結果を PR コメントに記載する

## 2. テンプレートと GitHub 操作

| 項目 | ルール |
| --- | --- |
| 操作手段 | `gh` を優先（要 GitHub ドメイン許可）。不可なら GitHub MCP |
| 複数行本文 | Git 管理外ファイルに置き `--body-file` で渡す（着手前はワークスペース内、着手後は worktree 内） |
| 新規 Issue | 不具合は `.github/ISSUE_TEMPLATE/bug_report.md`、その他は `change_request.md`（フロントマター・HTML コメントは除外） |
| PR 本文 | `.github/pull_request_template.md` を使用（HTML コメント除外）。既定ブランチで完了なら `Closes #123`、それ以外は `#123` |

## 3. レビューと対応ループ（最大 5 ターン）

### 3.1 経路の選択と手順

| 項目 | Codex CLI（優先） | `@codex review`（フォールバック） |
| --- | --- | --- |
| 前提確認 | `codex --version`（Windows では `codex.cmd` 可）と `codex doctor` で認証済みを確認 | リポジトリの Codex 接続・コードレビュー有効化を確認（未確認ならユーザーへ確認） |
| 事前準備 | worktree がクリーンで `HEAD` / `base` が PR と一致することを確認し `git merge-base` を取得（下記 WSL 制約に注意） | ローカルチェックアウト不要。GitHub 上の PR `head`・`base` とマージベース SHA を取得 |
| 開始コメント | `Codex CLI レビュー N / 5 — 開始` + 3 点 SHA | 先頭に `@codex review`、続けて `Codex コメントレビュー N / 5 — 開始` + 3 点 SHA |
| 実行・待機 | `codex review --base <base SHA>` を実行 | **ユーザー待ちで止まらず**、30〜60 秒間隔で GitHub API / `gh api` をポーリング（受付 2〜3 分・完了 10 分目安） |
| 結果コメント | `Codex CLI レビュー N / 5 — 結果` + 3 点 SHA・結果・対応記録 | `Codex コメントレビュー N / 5 — 結果` + 3 点 SHA・結果・対応記録 |

- **Windows worktree + WSL `codex` の制約**
  - `--relative-paths` なしの Windows worktree に WSL の `codex` を実行するとリポジトリ認識エラーやハングが起きる
  - 該当時は Git 管理外ディレクトリ（例：`worktrees.local/codex-review-<PR番号>`）へ一時 `git clone`・PR `head`/`base` チェックアウトして実行し、完了後に削除する
- **`@codex review` の完了確認**
  - 確認先：開始コメントへの Codex 本人のリアクション（👀 受付 / 👍 指摘なし完了）、開始時刻以降の Codex 本人の PR レビュー・インラインコメント・通常コメント
  - 今回の `head`（`commit_id` 等）に対する明示的な完了のみを完了とみなし、エラー応答や無関係なコメントは完了扱いしない

### 3.2 共通ルールとループ終了条件

- **担当・記録の検証**
  - 1 PR のレビューと対応は 1 セッションが専任する（引き継ぎ時は前担当の終了を確認）
  - 既存ターンは、現在認証中のアカウント（`gh api user --jq .login` 等）またはユーザー指定アカウントの未編集コメント（`lastEditedAt` 等で確認）のみを有効とする。不明・編集済み・別アカウントからの引き継ぎは事前にユーザーへ確認する
- **記録と自律継続**
  - レビュー 1 回＋指摘対応を 1 ターンとし、開始コメント投稿時点で開始済みとする（中断もカウント）
  - 結果コメントには開始時と同じ `head`・`base`・マージベース SHA、確認内容、指摘ごとの対応／見送り理由、修正後の確認結果・コミットを記録する（指摘なしでも記録）
  - 修正 push やベース変更で 3 点 SHA が変わった場合は、ユーザー待ちで止まらず次ターン（N+1）へ進む（Codex CLI・`@codex review` 共通）
- **終了と 5 ターン上限**
  - 要対応の指摘が解消し、最新の 3 点 SHA がレビュー済みの組と一致した時点で完了
  - 5 ターン終了時点でさらに次ターンが必要（5 ターン目の修正の再レビューを含む）なら、未解決項目と PR URL を残してユーザーに判断を求める（確認があるまで 6 ターン目は開始しない）

## 4. リモート CI 完了（Green）の確認

- `gh pr checks <PR番号>` 等で、最新の PR に対する `.github/workflows/ci.yml` の `check` ジョブを含む全チェックが完了・Green であることを確認する
- 実行中は完了まで待機する
- 全チェックの Green と最新の 3 点 SHA がレビュー済みの組と一致することを確認したら、対象 `head` SHA と CI 結果を PR コメント・最終報告に記載して完了とする（失敗・未起動時は **5.** を参照、SHA 変化時は **3.** へ戻る）

## 5. 異常時・失敗時の対応

| 事象 | 対応 |
| --- | --- |
| Codex CLI の失敗・ハング | 実行中プロセスを停止し、未完了として結果コメントに記録（原因解消後に次ターンで再実行） |
| `@codex review` の無反応・タイムアウト・エラー応答 | 未完了として結果コメントに記録し、Codex 接続・レビュー有効化・トリガー文言 `@codex review` を確認（解消後に次ターンで再依頼） |
| リモート CI が起動しない | マージコンフリクト等の原因を確認し、解消できなければ状況を PR コメントに残してユーザーへ報告 |
| リモート CI の失敗（コード・設定起因） | 失敗ログを確認して修正・ローカル確認・push し、**3. レビューと対応ループ** と CI 確認を再実施（5 ターン上限に従う） |
| リモート CI の失敗（一時障害・間欠的テスト失敗） | テストの間欠的失敗は `AGENTS.md` に従い失敗テスト名と出力全文を記録してから同一 SHA で再実行（再発・再実行不可ならユーザーへ報告） |

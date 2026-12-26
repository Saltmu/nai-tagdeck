# nai-tagdeck 画面デザインガイド（Precision Studio）

UI の追加・改修時に見た目・操作感・ダークモード対応・モバイル配慮がブレないようにするための基準。
値の正本は [src/styles/tokens.css](../src/styles/tokens.css) に置き、この文書では判断基準と再利用する部品をまとめる。

## 1. 基本方針（Precision Studio）

Fluent 2・Apple HIG・Atlassian Design System・IBM Carbon・Material Design 3 の強みを統合し、以下を基準とする。

- **ツール優先の密度設計**: タグ編集と画像生成を反復する作業画面のため、装飾より視認性・一覧性・操作回数の少なさを優先する。枠線の入れ子を避け、**サーフェス階層と繊細な 1px ヘアライン**で奥行きを作る。
- **ライト / ダーク同格**: すべての要素で両テーマのコントラスト（WCAG AA 以上）を確保する。[tokens.css](../src/styles/tokens.css) でテーマに依存するトークンを追加・変更するときは、`:root`、`@media (prefers-color-scheme: dark)` 内の `:root:not([data-theme='light'])`、`:root[data-theme='dark']` の 3 ブロックを常に同期させる。
- **意味別の役割分離**: ブランドアクセント（`--accent`）は主操作・現在地・フォーカスに絞り、重み・危険・成功・インペイント・精密参照はそれぞれ専用の `--status-*` トークンで区別する。
- **生成画像に左右されない操作性**: 生成画像・拡大ビューア・インペイントキャンバスの上に重なるボタンやツールバー・ポップオーバーは下地の明暗が不定のため、テーマ非連動の半透明ダークガラス（`--scrim-*` + `backdrop-filter`）に統一する。
- **情報設計の原則**:
  - 編集画面のカテゴリは集約表示（ベース 4 グループ／キャラクター 3 グループ、未分類は該当タグまたは下書きがあるときのみ表示）とする。
  - タグ辞書は設定画面から開く構成を維持し、ヘッダーには追加しない。
  - 設定画面はデスクトップ（`960px` 以上）で左サイドナビ＋右セクション一覧、モバイルで 1 カラムのセクション一覧とする。

## 2. デザイントークン（正本：`src/styles/tokens.css`）

### サーフェス・文字・ボーダー

| カテゴリ | トークン | 主な用途 |
| --- | --- | --- |
| サーフェス階層 | `--surface-canvas`, `--surface-sunken`, `--surface-default`, `--surface-raised`, `--surface-hover`, `--surface-overlay` | ページ最下層、窪んだ面（入力欄・ギャラリー背景・セグメント溝）、標準カード面、浮き面・ダイアログ、ホバー面、すりガラス重ね面 |
| 文字 | `--text`, `--muted`, `--text-subtle` | 本文、補助文・アイコン、プレースホルダーや控えめな注釈 |
| ボーダー階層 | `--border-subtle`, `--border-default`, `--border-strong` | カード外周・行区切りの極細線、標準コントロール枠、ホバー強調・スプリッタ |

### ブランド・意味別ステータスカラー

| カテゴリ | トークン | 主な用途 |
| --- | --- | --- |
| ブランド | `--accent`, `--accent-hover`, `--accent-text`, `--accent-soft`, `--accent-border` | 主操作（「生成する」）・選択中状態・フォーカス |
| 重み・注意 | `--status-weight`, `--status-weight-soft`, `--status-weight-border` | 正の重み強調、プリセット「変更あり」、辞書重複警告、有料ステップ目安 |
| 危険・エラー | `--status-danger`, `--status-danger-soft`, `--status-danger-border` | 負の重み、削除操作の文字／枠、エラー表示、Dangerゾーン |
| 危険操作（塗りつぶし） | `--danger-fill`, `--danger-fill-hover`, `--danger-fill-soft`, `--danger-fill-text` | 白文字を載せる赤背景の危険ボタン（テーマ非連動） |
| 成功・無料 | `--status-success`, `--status-success-soft`, `--status-success-border` | 無料生成・設定済み・完了・安全状態 |
| 情報・インペイント | `--status-info`, `--status-info-soft`, `--status-info-border` | インペイント中状態、更新／タブ同期バナー、チュートリアル情報ラベル |
| 精密参照 | `--status-ref`, `--status-ref-soft`, `--status-ref-border` | 精密参照 ON 状態（インペイントや主アクセントと色分離） |
| 通知・背景幕 | `--toast-bg`, `--toast-text`, `--backdrop`, `--backdrop-strong`, `--suggest-dim` | 下部トースト、モーダル背景（`::backdrop` は古いブラウザ互換のためフォールバック併記可）、ビューア暗転、候補表示時の周囲ディム |
| 画像上ダークガラス | `--scrim-bg`, `--scrim-bg-hover`, `--scrim-surface`, `--scrim-surface-strong`, `--scrim-control-bg`, `--scrim-control-hover`, `--scrim-border`, `--scrim-text`, `--scrim-muted`, `--scrim-accent`, `--scrim-accent-soft`, `--scrim-danger`, `--scrim-danger-soft`, `--scrim-warn`, `--scrim-done-*` | サムネイル操作ボタン、拡大ビューア・インペイントのツールバー／メニュー／詳細ポップオーバー（テーマ非連動） |
| テーマスウォッチ | `--swatch-light-*`, `--swatch-dark-*` | 設定画面「外観」カードのライト／ダーク／システム連動ミニプレビュー（テーマ非連動） |

### 角丸

新規コードでは原則として以下の 4 段階を使う。円形ボタンは `50%`、親の角丸に追従する要素は `inherit` を使ってよい。

| トークン | 値 | 主な用途 |
| --- | --- | --- |
| `--radius-sm` | `6px` | セグメント内項目、小さなチップ、連結ステッパー・内側要素 |
| `--radius-md` | `8px` | ボタン、入力欄、タブ、アコーディオン、メニュー項目 |
| `--radius-lg` | `12px` | カード、ダイアログ、パネル枠 |
| `--radius-pill` | `999px` | トースト、Lozenge、件数バッジ、ピル型ラベル |

例外として、構造固有の角丸はトークン化せず直書きしてよい（該当箇所に理由コメントを明記する）。

- `2px`: ドラッグハンドル（`dock.css` の `.dock-bar::before`）、インラインハイライト（`editor.css` の `.tag-name mark`）
- `4px`: 極小座標ラベル（`characters.css` の `.center-marker-label`）、インライン `code`（`token.css` の `.token-status code`）
- `16px 16px 0 0`: ボトムシートの上角（`dock.css` のモバイル時 `.dock`）

### 文字サイズ・数値揃え

- 基準は `body { font-size: 15px; line-height: 1.5; }`（[base.css](../src/styles/base.css)）。
- 数値（重み・サイズ・Anlas・件数・座標・ページ番号）には `.tabular-nums` または `font-variant-numeric: tabular-nums` を使う。
- **必須制約**: `input:not([type='checkbox'])` / `select` / `textarea` は iOS での自動ズームを防ぐため **`16px` 以上** を維持する。

| トークン | 値 | 主な用途 |
| --- | --- | --- |
| `--text-xs` | `0.75rem` | 件数バッジ、Lozenge、極小ラベル・補足 |
| `--text-caption` | `0.8rem` | フォームラベル、比較 UI の見出し・注記などの高密度な補助テキスト |
| `--text-sm` | `0.85rem` | 小ボタン、副次的な見出し・補足テキスト |
| `--text-base` | `0.95rem` | カード見出し、標準テキスト |
| `--text-lg` | `1.1rem` | ダイアログ見出し、利用枠パーセントなどの強調数値 |

例外として、単独ページの `h1` はページ固有サイズを直書きしてよい（該当箇所に理由コメントを明記する）。例：チュートリアルの `.tutorial-header-brand h1` は `1.2rem`。

### 影・ぼかし・モーション・重なり順・固定領域オフセット

- **影**: 通常カード面は `--shadow-card`、浮遊要素（メニュー・トースト・ダイアログ・コンソール・画像上オーバーレイ）は `--shadow-pop` を使う。
- **ぼかし・モーション**: すりガラス背景には `--blur-overlay`（画像上コントロールは `8px`〜`12px`）、微細な状態遷移には `--motion-fast` / `--motion-normal` を使う。
- **重なり順**: 画面全体に関わる重なりは必ず [tokens.css](../src/styles/tokens.css) の `--z-*`（10 刻み）に登録して使う。独立したスタッキングコンテキスト内の局所的な重なり（`0`〜`10`）のみ直書きしてよいが、適用範囲をコメントで明記する。
- **固定領域オフセット**: ヘッダー・ドック・下部バーとの重なり回避には `--header-height` / `--dock-offset` / `--dock-bar-height` / `--generate-bar-height` / `--latest-offset` を使う。

## 3. 再利用する共通部品

新しい UI を作るときは、専用クラスを新設する前に以下の既存クラスを優先利用する。

| 役割 | 主なクラス | 定義ファイル |
| --- | --- | --- |
| カード・折りたたみ | `.card`, `.card-head`, `.card-title`, `.accordion-list`, `.accordion`, `.accordion-summary`, `.accordion-body` | [cards.css](../src/styles/cards.css) |
| ボタン階層 | `.btn`（Outlined）, `.btn-primary`（Filled）, `.btn-tonal`（Tonal）, `.btn-subtle`（枠線なし）, `.btn-small`, `.btn-danger`, `.btn-danger-fill`, `.btn-ghost`, `.icon-btn`, `.icon-btn.has-label` | [buttons.css](../src/styles/buttons.css) |
| 状態バッジ（Lozenge） | `.lozenge`, `.lozenge-brand`, `.lozenge-weight`, `.lozenge-danger`, `.lozenge-success`, `.lozenge-info`, `.lozenge-ref` | [buttons.css](../src/styles/buttons.css) |
| 危険領域 | `.danger-zone`, `.danger-confirm` | [buttons.css](../src/styles/buttons.css) |
| フォーム・セグメント切替 | `.field`, `.inline-field`, `.form-actions`, `.form-error`, `.segmented`, `.segmented-item` | [forms.css](../src/styles/forms.css), [cards.css](../src/styles/cards.css) |
| ダイアログ | `.app-dialog`, `.app-dialog-confirm`, `.app-dialog-scroll`, `.app-dialog-title`, `.app-dialog-message`, `.app-dialog-details`, `.app-dialog-choices`, `.app-dialog-choice`, `.app-dialog-actions` | [dialog.css](../src/styles/dialog.css) |
| 通知・バナー | `.toast`, `.sw-update`, `.tab-sync`, `.error-banner` | [toast.css](../src/styles/toast.css), [sw-update.css](../src/styles/sw-update.css), [layout.css](../src/styles/layout.css) |

## 4. レスポンシブ・タッチ・アクセシビリティ

### ブレイクポイント

| 基準 | 役割 | 主な該当ファイル |
| --- | --- | --- |
| `1100px` | 2 ペイン（編集＋生成並列）⇔ 狭い画面（タブ切替＋下部固定コンソール） | [workbench.css](../src/styles/workbench.css), [dock.css](../src/styles/dock.css), [generate-bar.css](../src/styles/generate-bar.css), [latest.css](../src/styles/latest.css) |
| `960px` | 設定画面の 2 カラム（左サイドナビ＋右セクション）⇔ 1 カラム | [settings.css](../src/styles/settings.css) |
| `768px` | モバイル ⇔ タブレット／デスクトップ（ヘッダー余白、フォーム列、タグ行折り返し） | [responsive.css](../src/styles/responsive.css), [layout.css](../src/styles/layout.css), [seed-lock.css](../src/styles/seed-lock.css) |
| `@container` | ペイン幅に応じたグリッド列数切替（`620px` / `980px`） | [workbench.css](../src/styles/workbench.css) |
| 局所ブレイクポイント | 特定要素の溢れ・折り返し防止（例：`389px`, `519px`, `720px`, `804px`, `900px`） | 新設時は何を防ぐ値かをコメントに明記する |

### タッチ・安全領域・アクセシビリティ

- **操作領域**: 標準の `.btn`・入力欄は `min-height: 40px`、`.btn-small` は `34px`、`.icon-btn` は `36px`。タッチ端末（`@media (pointer: coarse)`）での拡大・間引きルールは [touch.css](../src/styles/touch.css) に集約し、主要操作は `44px` を目安とする。
- **ダブルタップズーム抑制**: 連打や切替を行う操作ボタンには `touch-action: manipulation` を付ける。
- **安全領域**: 画面端に接する固定要素・左右余白には `env(safe-area-inset-*)` を使う。
- **フォーカス・モーション・読み上げ**:
  - `:focus-visible` のアウトライン（[base.css](../src/styles/base.css)）を消さない。
  - アニメーションを追加するときは `@media (prefers-reduced-motion: reduce)` でも最終状態が正しく機能することを確認する。
  - 視覚的に隠すラベルには `.visually-hidden` を使う。

## 5. 改修時のチェックリスト（Do / Don't）

- **Do**: [tokens.css](../src/styles/tokens.css) のセマンティック変数と既存の共通クラスを優先して使う。
- **Do**: UI を変更したときは「ライト／ダーク」と「広い画面（1100px 以上）／狭い画面（768px 未満）」の両方を確認する。
- **Do**: 機能別 CSS を追加するときは [styles.css](../src/styles.css) の読み込み順（トークン → ベース・共通部品 → 機能別 → レスポンシブ／タッチ）を意識して配置する。
- **Don't**: [tokens.css](../src/styles/tokens.css) 以外の CSS に `#hex` カラーを直書きしない。
- **Don't**: 廃止済みの旧エイリアス（`--bg`, `--surface`, `--surface-2`, `--border`, `--danger`, `--weighted`, `--radius`, `--shadow`, `--overlay-*`）を使わない（[tests/designTokens.test.ts](../tests/designTokens.test.ts) で自動検証）。
- **Don't**: [touch.css](../src/styles/touch.css) 以外の CSS に `@media (pointer: coarse)` を書かない。
- **Don't**: `--z-*` に登録されていない大きな `z-index`（例：`9999`）を場当たりで書かない。
- **Don't**: 入力要素の `font-size` を `16px` 未満に下げない。

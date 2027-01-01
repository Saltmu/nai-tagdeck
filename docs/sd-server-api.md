# stable-diffusion.cpp (`sd-server`) API 調査・検証メモ

調査・検証日: 2027-01-01。関連 Issue: #264 / #265。  
対象リポジトリ: `leejet/stable-diffusion.cpp` `master`（commit `400a53052b71177602590abfb33f8a39829d7d0a`、2026-12-27 / Release `master-1352-400a530`）。

> 本メモは `leejet/stable-diffusion.cpp` のソースコード・公式ドキュメント・`nai-tagdeck` 現行実装の照合に加え、Windows 実機（GPU + 実ブラウザ 3 種）で `sd-server` を起動・接続して実測した結果をまとめたもの。Anima 実モデルおよび Safari など未実測の範囲は末尾「5. 未検証事項」に明記する。

## 出典（stable-diffusion.cpp 内）

- サーバー API 仕様: `examples/server/api.md`
- サーバー起動・設定ガイド: `examples/server/README.md`
- アクセス制御・CORS 実装: `examples/server/server_access.cpp`
- 非同期ジョブ・結果生成実装: `examples/server/async_jobs.cpp`
- レシピ定義: `examples/server/recipes/sdxl-checkpoint.json`、`examples/server/recipes/anima.json`
- モデルガイド: `docs/models/anima.md`
- サンプラー・スケジューラー定義: `src/core/option_types.cpp`
- プロンプト重み解析: `src/core/util.cpp`（`parse_prompt_attention`）、`src/conditioning/conditioner.hpp`（`AnimaConditioner`）

## 実機検証環境

- **OS / GPU**: Windows 11 (x64) / NVIDIA GeForce RTX 5050（VRAM 8 GiB, Vulkan0 認識）
- **検証バイナリ**: `leejet/stable-diffusion.cpp` Release `master-1352-400a530` の `sd-master-400a530-bin-win-vulkan-x64.zip`（`sd-server.exe --version` 出力: `stable-diffusion.cpp version unknown, commit 400a530`）
- **検証モデル（SDXL）**: `JANKU v7.777.safetensors`（6.6 GiB、SDXL チェックポイント）
- **検証ブラウザ**: Google Chrome `159.0.8154.113`、Microsoft Edge `159.0.4402.78`、Mozilla Firefox `155.0.1`（いずれもヘッドレス＋DevTools Protocol / WebDriver BiDi 制御）

## 1. 起動コマンドと基本設定

既定のリッスン先は `http://127.0.0.1:8368`（`--listen-ip 127.0.0.1`、`--listen-port 8368`）。  
別オリジン（ブラウザ）から直接リクエストする場合は `--cors-origins` の指定が必要。

### SDXL 起動例（実機確認済み）

```powershell
.\sd-server.exe `
  --listen-ip 127.0.0.1 `
  --listen-port 8368 `
  --model "C:\path\to\sdxl-model.safetensors" `
  --offload-to-cpu `
  --vae-tiling `
  --cors-origins http://localhost:5173
```

- **8 GiB VRAM 実測所見**: RTX 5050（VRAM 8 GiB）で `--offload-to-cpu` / `--vae-tiling` なしに 1024×1024 を生成したところ、20 steps のサンプリング自体は 36.96 秒（約 1.09 it/s）で完了したものの、直後の VAE デコードでメモリ圧迫により 50 秒以上停滞した。`--offload-to-cpu --vae-tiling` を付与すると、1024×1024 / 20 steps が **62.8 秒**、512×512 / 8 steps が **9.7 秒** で安定完了した（8 GiB 以下の GPU 向け推奨オプションとして #270 のガイドにも記載する）。

### Anima 起動例（公式ドキュメント・レシピ準拠、実機未実行）

```sh
./sd-server \
  --model-dir models \
  --diffusion-model models/diffusion_models/anima-preview.safetensors \
  --vae models/vae/qwen_image_vae.safetensors \
  --llm models/text_encoders/qwen_3_06b_base.safetensors \
  --offload-to-cpu \
  --cors-origins http://localhost:5173
```

### 主なネットワーク・アクセスオプション

| オプション | 既定値 | 役割 |
| --- | --- | --- |
| `--listen-ip <ip>` | `127.0.0.1` | リッスン先 IP（または `.sock` パス） |
| `--listen-port <port>` | `8368` | リッスンポート |
| `--cors-origins <origins>` | なし | クロスオリジン許可リスト（カンマ区切り） |
| `--api-key <key>` / `--api-key-file <file>` | なし | `Authorization: Bearer <key>` または `X-Api-Key: <key>` 認証 |
| `--max-pending-jobs <count>` | `64` | 同時キュー上限 |
| `--max-generation-pixels <pixels>` | `33554432` | 1 枚あたり最大画素数（4096〜67108864、各辺上限 16384） |
| `--offload-to-cpu` / `--vae-tiling` | 無効 | 低 VRAM 環境向けのモデル退避・VAE タイル分割デコード |

## 2. 採用 API ファミリ: ネイティブ `sdcpp API`（`/sdcpp/v1/*`）

`sd-server` は `OpenAI API`（`/v1/*`）、`sdapi`（`/sdapi/v1/*`）、ネイティブ `sdcpp API`（`/sdcpp/v1/*`）の 3 系統を公開する。  
後続の実装では **`sdcpp API`** を採用する。

- `OpenAI API` / `sdapi` は HTTP レベルで同期実行となり、キャンセルや進捗取得が扱いにくいほか、レスポンスに `seed` が返らない（`sdapi` は `info: ""` 固定）。
- `sdcpp API` は非同期ジョブ・進捗（`progress`）・キャンセル・`capabilities` 取得に対応し、完了レスポンスに `b64_json` と `generation_info` の両方が含まれる。
- サーバー API 共通仕様として、プロンプト内の `<lora:...>` 記法は意図的に解析されない（LoRA は構造化フィールド `lora` のみ対応）。

### 1 枚生成のリクエストと取得フロー（実機確認済み）

1. **機能・制限確認（任意）**: `GET /sdcpp/v1/capabilities`
   - `samplers`（21 種）、`schedulers`（18 種、`normal` 含む）、`limits`（`min_width: 64`, `min_height: 64`, `max_width: 16384`, `max_height: 16384`, `max_generation_pixels: 33554432`, `max_batch_count: 8`, `max_queue_size`）、`model`（`name`, `path`, `stem`）、`runtime.state`（`"empty"` / `"configured"` 等）、`supported_modes`（`["img_gen"]`）を取得できる。
   - **実装上の注意点（実測）**: CLI の `--model` で起動した場合、`runtime.origin` は `"command_line"`、`runtime.recipe` は `null`、`runtime.runtime_recipe.size_multiple` は **`8`** となり、`defaults_by_mode.img_gen` の `width` / `height` / `sample_method` / `scheduler` / `sample_steps` / `txt_cfg` はいずれも `null` で返る。クライアント側（#268）は `defaults_by_mode` が `null` でも動作するよう安全な既定値を持つ必要がある。

2. **ジョブ投入**: `POST /sdcpp/v1/img_gen` → `202 Accepted`

```json
{
  "prompt": "1girl, solo, (blue eyes:1.2), [red scarf], upper body",
  "negative_prompt": "lowres, bad anatomy",
  "width": 1024,
  "height": 1024,
  "seed": 123456789,
  "batch_count": 1,
  "embed_image_metadata": true,
  "output_format": "png",
  "sample_params": {
    "sample_method": "euler_a",
    "scheduler": "karras",
    "sample_steps": 20,
    "guidance": {
      "txt_cfg": 5.0
    }
  }
}
```

実測応答例（`202 Accepted`）:

```json
{
  "created": 1798781019252,
  "id": "job_1a2cfb42476_00000000",
  "kind": "img_gen",
  "poll_url": "/sdcpp/v1/jobs/job_1a2cfb42476_00000000",
  "status": "queued"
}
```

3. **ポーリングとキャンセル**: `GET /sdcpp/v1/jobs/{id}` / `POST /sdcpp/v1/jobs/{id}/cancel`
   - `status` は `queued` → `generating` → `completed` / `failed` / `cancelled` と遷移する（実行中ステータスは `running` ではなく **`generating`** である点に注意）。
   - `progress` には `stage`（実測値: `"waiting"`, `"executing"`, `"encoding"`）、`detail`、`completed`、`total`、`unit`、`rate`、`pass`、`elapsed_ms`、`stage_elapsed_ms` が入る。
   - キャンセル時は `POST /sdcpp/v1/jobs/{id}/cancel` が `200 OK`（`cancel_requested: true`）を返し、後続のポーリングで `status: "cancelled"`・`error: {"code":"cancelled","message":"job cancelled by client"}` を確認した。

4. **画像と `seed` の取得（実機確認済み）**:

```json
{
  "id": "job_1a2cfb42476_00000000",
  "kind": "img_gen",
  "status": "completed",
  "cancel_requested": false,
  "result": {
    "output_format": "png",
    "images": [
      {
        "index": 0,
        "b64_json": "iVBORw0KGgoAAA...",
        "generation_info": "# version: 0.0.0\n\nvar {\n    cfg_scale = 5.0\n    ...\n    seed = 123456789\n    ...\n}\n..."
      }
    ]
  },
  "error": null
}
```

- **画像**: `result.images[0].b64_json` を Base64 デコードして `Blob` 化し、既存の `ImageResult`（`{ blob, seed? }`）へ変換する。1024×1024 指定時の実測では 1,845,968 バイトの有効な 1024×1024 PNG を取得できた。
- **PNG 埋め込みメタデータ（実測）**: `embed_image_metadata: true` 時、生成 PNG には `iTXt` チャンクが 2 件埋め込まれる。
  1. `dgl`: `generation_info` と同一の DGL スクリプト
  2. `parameters`: A1111 互換テキスト（例: `1girl, solo, ...\nNegative prompt: ...\nCFG scale: 5.0, Eta: 1.0, Seed: 123456789, Steps: 20, Sampler: Euler a, Schedule type: Karras, Size: 1024x1024, Model: JANKU v7.777.safetensors, VAE: JANKU v7.777.safetensors, Version: stable-diffusion.cpp`）
- **`seed` の実測と採用方針（重要）**:
  - `result.images[0].generation_info` は A1111 形式ではなく **DGL スクリプト形式**であり、`var { ... seed = <整数> ... }` の行にシード値が出力される。
  - `seed: -1` を送った実測では、`seed = 8988825887882859404` のように **64-bit 乱数**が生成された。これは JavaScript の `Number.MAX_SAFE_INTEGER`（`9,007,199,254,740,991`）および `nai-tagdeck` の `SEED_MAX`（`4,294,967,295`）を超えるため、`number` 型へそのまま復元すると精度欠落・クランプが起きる。
  - したがって後続の #268 では **`seed: -1` を送信せず、ランダム生成時もクライアント側で 32-bit 符号なし整数（`0`〜`4,294,967,295`）を生成して明示送信し、その値を `ImageResult.seed` として保持する**方針とする。フォールバックで `generation_info` を解析する場合も、DGL の `var { ... seed = <digits> ... }` 形式と 64-bit 超過時の扱い（範囲外は破棄等）に留意する。

### 主なエラー例（実測＋ソース確認）

| HTTP / 状態 | 応答例・意味 | 確認方法 |
| --- | --- | --- |
| `400 Bad Request` | サンプラー等パラメータ不正: `{"error":"invalid generation parameters"}` | 実測 |
| `400 Bad Request` | 寸法範囲外: `{"error":"generation dimensions must be in the range [1, 16384]"}` | 実測 |
| `400 Bad Request` | モデル選択不正（`code: "invalid_model_config"`） | ソース確認 |
| `401 Unauthorized` | API キー未指定・不一致: `{"error":{"code":401,"message":"Invalid API Key","type":"authentication_error"}}`（`WWW-Authenticate: Bearer realm="sd-server"` 付与。`Authorization: Bearer` / `X-Api-Key` いずれも認証成功を実測） | 実測 |
| `403 Forbidden` | 許可外 `Origin`: `{"error":"Request origin is not allowed"}` | 実測 |
| `404 Not Found` | 存在しないジョブ ID: `{"error":"job not found"}` | 実測 |
| `429 Too Many Requests` | ジョブキュー満杯（`--max-pending-jobs` 超過）: `{"error":"job queue is full"}` | 実測 |
| `503 Service Unavailable` | モデル未構成: `{"error":"No current model is configured","code":"model_not_loaded"}` | 実測 |
| ジョブ `status: "cancelled"` | キャンセル完了: `error: {"code":"cancelled","message":"job cancelled by client"}` | 実測 |
| ジョブ `status: "failed"` | 生成失敗: `error: {"code":"generation_failed","message":"generate_image returned empty results"}` | ソース確認 |

## 3. SDXL と Anima の対応差

### 重み記法

- SDXL・Anima ともに `parse_prompt_attention()`（`src/core/util.cpp`）を使用し、以下を解釈する:
  - `(tag)`: ×1.1
  - `[tag]`: ÷1.1
  - `(tag:1.2)`: 数値倍率指定（符号付き浮動小数点数を受理）
  - リテラル括弧・バックスラッシュは `\\` `\(` `\)` `\[` `\]` でエスケープが必要
  - `BREAK` は区切りトークン扱い
- **Anima 固有の差**（`AnimaConditioner::tokenize`、`src/conditioning/conditioner.hpp`）:
  - Qwen3 側トークンの重みは一律 `1.0` に固定され、**T5 側トークンにのみ重みが適用される**。
  - SDXL は CLIP 全体に重みが適用される（実測でも `(blue eyes:1.2), [red scarf]` を含むプロンプトでエラーなく 1024×1024 生成を完了）。
- **NovelAI 記法からの変換ルール（#267 で確定・`src/lib/localPrompt.ts`）**:
  - **SDXL / Anima 共通の構文**: `parse_prompt_attention()` 互換の `(tag:w)` 形式へ統一し、タグ文字列内の `\` `(` `)` `[` `]` は `\\` `\(` `\)` `\[` `\]` でエスケープする。重み `1` は括弧なしのタグ文字列そのままを出力する。
  - **モデルごとの効き方の差**:
    - **SDXL**: `(tag:w)` の重みが CLIP 全体に適用される。
    - **Anima**: 同じ `(tag:w)` 構文を受理するが、`AnimaConditioner::tokenize` により Qwen3 側重みは `1.0` 固定・T5 側トークンのみ重み適用となるため、SDXL より効果は緩やかになる。
  - **表現できない場合の扱い**:
    - **正のプロンプトの負の重み（`w < 0`、例: `-1::hat::` / `-1.5::glasses::`）**: SDXL / Anima の正プロンプト強調では NovelAI 相当の「取り除く」意味を表現できないため、正のプロンプトから除外し、絶対値の重みでネガティブプロンプト末尾へ移す（`-1` → `hat`、`-1.5` → `(glasses:1.5)`）。
    - **重み `0`（`0::tag::`）およびネガティブ側の `w <= 0`**: 意味のある強調・打ち消しとして表現できないため出力から除外する。
    - **キャラクター座標（`center`）**: 単一プロンプトへ結合する際、座標指定は破棄して ON のキャラクターを順に結合する（キャラ個別ネガティブはネガティブ側へ結合）。
    - **ケモノモード自動付与（`fur dataset`）**: ローカル生成時は自動付与を行わない（編集状態や NovelAI 向け出力は維持）。
    - **`<lora:...>` 埋め込み**: サーバー API 非対応のため変換対象外。

| 入力（NovelAI / 編集状態） | SDXL / Anima 変換結果（正） | ネガティブ側への反映 |
| --- | --- | --- |
| `1girl`（重み `1`） | `1girl` | — |
| `1.2::blue eyes::` | `(blue eyes:1.2)` | — |
| `{smile}`（×1.05） / `{{sparkle}}`（×1.1） | `(smile:1.05)` / `(sparkle:1.1)` | — |
| `[shadow]`（÷1.05 → 0.95） | `(shadow:0.95)` | — |
| `miku (vocaloid)`（重み `1.15`） | `(miku \(vocaloid\):1.15)` | — |
| `-1::hat::` / `-1.5::glasses::` | （正から除外） | `hat` / `(glasses:1.5)` を末尾へ追加 |
| `0::skip::` | （除外） | — |

### サイズ

- サーバー上限（`GET /sdcpp/v1/capabilities` 実測）: `min_width: 64`, `min_height: 64`, `max_width: 16384`, `max_height: 16384`、既定最大画素数 `33,554,432`（`--max-generation-pixels` で 4,096〜67,108,864 の範囲調整可）。
- レシピ定義:
  - **SDXL（`sdxl-checkpoint.json`）**: `size_multiple: 64`、既定 `1024×1024`
  - **Anima（`anima.json`）**: `size_multiple` 未指定（Web UI 既定 `8`）、既定 `1024×1024`
  - なお、CLI `--model` 起動時は `capabilities.runtime.runtime_recipe.size_multiple` が `8` を返すため、SDXL を安全に扱うにはクライアント側で 64 の倍数（またはモデル種別に応じた倍数）を維持する方が安全。
- `nai-tagdeck` 側ではローカル選択時に NovelAI 無料枠制約（`isValidFreeSize`）をバイパスし、64 の倍数かつ `limits` の範囲内で指定できるようにする。

### サンプラー

`stable-diffusion.cpp` は以下の 21 種をサポートする（`src/core/option_types.cpp` および実測 `GET /sdcpp/v1/capabilities` で一致を確認）:

`euler`, `euler_a`, `heun`, `dpm2`, `dpm++2s_a`, `dpm++2m`, `dpm++2mv2`, `ipndm`, `ipndm_v`, `lcm`, `ddim_trailing`, `tcd`, `res_multistep`, `res_2s`, `er_sde`, `euler_cfg_pp`, `euler_a_cfg_pp`, `euler_ge`, `dpm++2m_sde`, `dpm++2m_sde_bt`, `lms`

- **レシピ既定**:
  - SDXL: 既定 CFG `5` / `20` steps（`clip_skip`, `shifted_timestep` 対応）
  - Anima: 既定 `euler` / CFG `4` / `20` steps（`flow_shift` 対応）。Anima Turbo は `euler` / CFG `1` / `8〜12` steps。
- **`nai-tagdeck` 既存 6 種との対応表**:

| `nai-tagdeck`（NovelAI） | `sd-server`（`sample_method`） | 備考 |
| --- | --- | --- |
| `k_euler_ancestral` | `euler_a` | 1:1 対応（SDXL 実測済み） |
| `k_euler` | `euler` | 1:1 対応（Anima 既定） |
| `k_dpmpp_2s_ancestral` | `dpm++2s_a` | 1:1 対応 |
| `k_dpmpp_2m_sde` | `dpm++2m_sde` | 1:1 対応 |
| `k_dpmpp_2m` | `dpm++2m` | 1:1 対応 |
| `k_dpmpp_sde` | `dpm++2m_sde`（フォールバック） | 完全一致なし |

### ノイズスケジュール（スケジューラー）

`stable-diffusion.cpp` は以下の 17 種＋別名 `normal`（`discrete` と同義）をサポートする（実測 `GET /sdcpp/v1/capabilities` の 18 要素と一致を確認）:

`discrete` (`normal`), `karras`, `exponential`, `ays`, `gits`, `sgm_uniform`, `simple`, `smoothstep`, `kl_optimal`, `lcm`, `bong_tangent`, `ltx2`, `logit_normal`, `flux2`, `flux`, `beta`, `llada_image`

- **`nai-tagdeck` 既存 3 種との対応表**:

| `nai-tagdeck`（NovelAI） | `sd-server`（`scheduler`） | 備考 |
| --- | --- | --- |
| `karras` | `karras` | 1:1 対応（SDXL 実測済み） |
| `exponential` | `exponential` | 1:1 対応 |
| `polyexponential` | `karras`（または `discrete` へフォールバック） | 非対応 |

## 4. ブラウザ接続可否（実測）と採用構成

### 実ブラウザ接続テスト結果（Chrome 159 / Edge 159 / Firefox 155）

`sd-server`（モデル未ロード状態: `GET /sdcpp/v1/capabilities` は `200`、`POST /sdcpp/v1/img_gen` は `OPTIONS 204` 通過後に `503` JSON を返す構成）の前段に透過ログプロキシを置き、3 ブラウザから実際に `fetch()` を実行して CSP・CORS・Mixed Content・ブラウザ権限・送信ヘッダーを実測した。

| 接続元ページ | 条件 | Chrome 159 | Edge 159 | Firefox 155 | 実測した要因・通信内容 |
| --- | --- | --- | --- | --- | --- |
| 開発環境 `http://localhost:5173`（`npm run dev`） | `--cors-origins` なし（`GET`） | ブロック | ブロック | ブロック | `sd-server` が `403`（`ACAO` なし）を返し CORS エラー |
| 開発環境 `http://localhost:5173`（`npm run dev`） | `--cors-origins` あり（`GET` / `POST`） | **成功** | **成功** | **成功** | `GET 200`、`POST` は `OPTIONS 204` → `POST 503` JSON を正常取得 |
| ローカル本番ビルド `http://localhost:4173`（`npm run preview`） | 現行 CSP のまま、`--cors-origins` あり（`GET`） | ブロック | ブロック | ブロック | `dist/index.html` 埋め込み `<meta>` CSP の `connect-src 'self' https://image.novelai.net` に違反（通信未発生） |
| ローカル HTTP `http://localhost:18372` | CSP に `http://127.0.0.1:* http://localhost:*` 追加＋`--cors-origins` あり（`POST`） | **成功** | **成功** | **成功** | `OPTIONS 204` → `POST 503` JSON を正常取得 |
| 公開 HTTPS `https://shishio.x0.to/nai-tagdeck/` | 現行 CSP のまま、`--cors-origins` あり（`GET`） | ブロック | ブロック | ブロック | 現行 `connect-src` に違反し即ブロック（通信未発生） |
| 公開 HTTPS `https://example.com/`（CSP 制約なし） | `--cors-origins https://example.com`、権限未許可（`GET` / `POST`） | ブロック | ブロック | 応答待ち停止 | Chrome / Edge は `net::ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS`（`LocalNetworkAccessPermissionDenied`）で即ブロック。Firefox は権限確認待ちでタイムアウト（`NS_BINDING_ABORTED`）。いずれもサーバー未到達 |
| 公開 HTTPS `https://example.com/`（CSP 制約なし） | `--cors-origins https://example.com`、**`loopback-network` 権限許可**（`POST`） | **成功** | **成功** | **成功** | `OPTIONS 204` → `POST 503` JSON を正常取得。Mixed Content ブロックなし |

### 実測から判明した重要ポイント

1. **現行 `CSP_META` はローカル配信（`npm run preview`）でもループバック接続をブロックする**:
   - `vite.config.ts` の `cspPlugin` は `apply: 'build'` で `dist/index.html` に `connect-src 'self' https://image.novelai.net` を埋め込むため、`npm run preview` で開いた場合でも `http://127.0.0.1:8368` への `fetch()` がブロックされる。
   - したがってローカル配信・公開 HTTPS 配信のいずれでも、`fetch()` で直接ループバック接続を行うなら `vite.config.ts` と `deploy/htaccess.example` の `connect-src` 拡張（または同一オリジンのリバースプロキシ）が必須となる。
2. **現行 3 ブラウザでは PNA プリフライトヘッダーではなく `loopback-network` 権限がゲートになる**:
   - 事前のコード調査では `server_access.cpp` が `Access-Control-Allow-Private-Network: true` を返さない点によるブロックを懸念していたが、実測した Chrome 159 / Edge 159 / Firefox 155 ではいずれも `Access-Control-Request-Private-Network` を送信せず、代わりに **Local Network Access の `loopback-network` 権限**が判定に使われた。
   - ユーザーが `loopback-network` 権限を許可し、`sd-server` 側に `--cors-origins https://<配信オリジン>` が設定され、かつ `connect-src` がループバックを許可していれば、**HTTPS 公開サイト → `http://127.0.0.1:8368` の直接接続（`OPTIONS` プリフライト＋`POST` JSON 含む）が Chrome / Edge / Firefox の 3 ブラウザで成立する**。
   - `Cross-Origin-Resource-Policy: same-origin` は `sd-server` から常に付与されるが、`fetch()` で JSON 内の `b64_json` を取得して `Blob` → `blob:` URL 化する構成では問題にならない。

### 採用する構成方針

後続の #268・#269・#270 では、以下の構成を採用する。

1. **接続先 URL と CSP（#270）**:
   - `vite.config.ts`（`CSP_DIRECTIVES`）および `deploy/htaccess.example` の `connect-src` を、`https://image.novelai.net` に加えてループバック限定（`http://127.0.0.1:* http://localhost:*`、必要に応じて `https://127.0.0.1:* https://localhost:*`）へ最小拡張する。
   - これにより、ローカル本番ビルド配信（`npm run preview`）と公開 HTTPS 配信（Chrome / Edge / Firefox＋`loopback-network` 権限許可）の双方で、`http://127.0.0.1:8368`（任意ポート含む）へ直接接続できる。
2. **開発環境（#270）**:
   - 基本は `sd-server --cors-origins http://localhost:5173` による直接接続とする。
   - Vite の `server.proxy`（例: `/sdcpp` → `http://127.0.0.1:8368`）を併用する場合、同一オリジンの `POST` でもブラウザは `Origin: http://localhost:5173` を送信するため、`changeOrigin: true` で `Host` を `127.0.0.1:8368` に書き換えただけでは `server_access.cpp` の `origin == "http://" + host` 検証に一致せず `403 Request origin is not allowed` になる。`--cors-origins http://localhost:5173` を併記するか、開発プロキシ側で `Host` を `localhost:5173` のまま維持する（`changeOrigin: false`）／上流の `Origin` ヘッダーを調整する必要がある。
3. **ユーザー向け標準案内（#270 ガイド）**:
   - **Chrome / Edge / Firefox**: 公開 HTTPS 版またはローカル配信版から `sd-server --cors-origins <利用オリジン>` へ接続し、ブラウザのローカルネットワーク（ループバック）アクセス確認が出た場合は許可する。
   - **Safari や権限許可を避けたい環境**: HTTPS → HTTP ループバックが Mixed Content 等で制限される可能性があるため、ローカル配信（`npm run preview` 等）または同一オリジンのローカル HTTPS リバースプロキシ経由を代替手順として案内する（なお `server_access.cpp` は `Origin` が `http://<Host>` と一致する場合のみ同一オリジンとみなすため、HTTPS リバースプロキシ経由の `POST` でも `sd-server` 側に `--cors-origins https://<プロキシオリジン>` を指定するか、プロキシ側で上流の `Origin` ヘッダーを除去・調整する）。

## 5. 未検証事項

- [ ] **Anima 実モデルでの生成確認**: ローカル環境に Anima モデル（`anima-preview.safetensors` / `qwen_image_vae.safetensors` / `qwen_3_06b_base.safetensors` 等）が未取得のため未検証。`sd-server` 起動・1 枚生成・重み記法の実効挙動はモデル取得後に #270 で実機確認する。
- [ ] **Safari（macOS / iOS）での実機接続確認**: Windows 環境での検証のため未実測。公開 HTTPS → `http://127.0.0.1:8368` での Mixed Content 制限の有無を確認する必要がある。
- [ ] **有頭（headed）ブラウザ UI での `loopback-network` 権限プロンプト挙動と、ローカル HTTPS リバースプロキシ構成の実機確認**: 今回のブラウザ検証はヘッドレス＋権限 API で実施したため、初回アクセス時の権限ダイアログ表示・拒否後の再許可手順は #270 の利用ガイド作成時に確認する。
- [ ] **CUDA 版バイナリ（`win-cuda12-x64`）での RTX 5050 動作比較**: 今回は Vulkan 版（`sd-master-400a530-bin-win-vulkan-x64.zip`）で実測した。CUDA 版の対応可否・生成速度は必要に応じて別途確認する。

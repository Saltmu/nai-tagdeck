# stable-diffusion.cpp (`sd-server`) API 調査メモ

調査日: 2027-01-01。関連 Issue: #264 / #265。  
対象リポジトリ: `leejet/stable-diffusion.cpp` `master`（commit `400a53052b71177602590abfb33f8a39829d7d0a`、2026-12-27 / Release `master-1352-400a530`）。

> 本メモは `leejet/stable-diffusion.cpp` のソースコード・公式ドキュメントおよび `nai-tagdeck` 現行実装の照合結果に基づく。実 GPU 環境での生成結果および実ブラウザ（Chrome / Edge / Firefox / Safari）での通信挙動は末尾「未検証事項」に明記する。

## 出典（stable-diffusion.cpp 内）

- サーバー API 仕様: `examples/server/api.md`
- サーバー起動・設定ガイド: `examples/server/README.md`
- アクセス制御・CORS 実装: `examples/server/server_access.cpp`
- 非同期ジョブ・結果生成実装: `examples/server/async_jobs.cpp`
- レシピ定義: `examples/server/recipes/sdxl-checkpoint.json`、`examples/server/recipes/anima.json`
- モデルガイド: `docs/models/anima.md`
- サンプラー・スケジューラー定義: `src/core/option_types.cpp`
- プロンプト重み解析: `src/core/util.cpp`（`parse_prompt_attention`）、`src/conditioning/conditioner.hpp`（`AnimaConditioner`）

## 1. 起動コマンドと基本設定

既定のリッスン先は `http://127.0.0.1:8368`（`--listen-ip 127.0.0.1`、`--listen-port 8368`）。  
別オリジン（ブラウザ）から直接リクエストする場合は `--cors-origins` の指定が必要。

### SDXL 起動例

```sh
./sd-server \
  --model-dir models \
  --model models/checkpoints/<sdxl-model>.safetensors \
  --cors-origins http://localhost:5173
```

### Anima 起動例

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

## 2. 採用 API ファミリ: ネイティブ `sdcpp API`（`/sdcpp/v1/*`）

`sd-server` は `OpenAI API`（`/v1/*`）、`sdapi`（`/sdapi/v1/*`）、ネイティブ `sdcpp API`（`/sdcpp/v1/*`）の 3 系統を公開する。  
後続の実装では **`sdcpp API`** を採用する。

- `OpenAI API` / `sdapi` は HTTP レベルで同期実行となり、キャンセルや進捗取得が扱いにくいほか、レスポンスに `seed` が返らない（`sdapi` は `info: ""` 固定）。
- `sdcpp API` は非同期ジョブ・進捗（`progress`）・キャンセル・`capabilities` 取得に対応し、完了レスポンスに `b64_json` と `generation_info` の両方が含まれる。
- サーバー API 共通仕様として、プロンプト内の `<lora:...>` 記法は意図的に解析されない（LoRA は構造化フィールド `lora` のみ対応）。

### 1 枚生成のリクエストと取得フロー

1. **機能・既定値確認（任意）**: `GET /sdcpp/v1/capabilities`
   - `samplers`、`schedulers`、`defaults_by_mode.img_gen`、`limits`、`features_by_mode.img_gen` を取得できる。
2. **ジョブ投入**: `POST /sdcpp/v1/img_gen` → `202 Accepted`

```json
{
  "prompt": "1girl, solo, (blue eyes:1.2)",
  "negative_prompt": "lowres, bad anatomy",
  "width": 1024,
  "height": 1024,
  "seed": 123456789,
  "batch_count": 1,
  "embed_image_metadata": true,
  "output_format": "png",
  "sample_params": {
    "sample_method": "euler",
    "scheduler": "discrete",
    "sample_steps": 20,
    "guidance": {
      "txt_cfg": 5.0
    }
  }
}
```

応答例（`202 Accepted`）:

```json
{
  "id": "job_01HTXYZABC",
  "kind": "img_gen",
  "status": "queued",
  "created": 1775401200000,
  "poll_url": "/sdcpp/v1/jobs/job_01HTXYZABC"
}
```

3. **ポーリング**: `GET /sdcpp/v1/jobs/{id}`（中断時は `POST /sdcpp/v1/jobs/{id}/cancel`）
   - `status` が `completed` / `failed` / `cancelled` になるまでポーリングする。
4. **画像と `seed` の取得**（`examples/server/async_jobs.cpp` より）:

```json
{
  "id": "job_01HTXYZABC",
  "kind": "img_gen",
  "status": "completed",
  "result": {
    "output_format": "png",
    "images": [
      {
        "index": 0,
        "b64_json": "iVBORw0KGgoAAA...",
        "generation_info": "..."
      }
    ]
  },
  "error": null
}
```

- **画像**: `result.images[0].b64_json` をデコードして `Blob` 化し、既存の `ImageResult`（`{ blob, seed? }`）へ変換する。
- **`seed`**: ランダム生成時はクライアント側で非負整数を生成して送信する運用を基本とする。`-1` を送った場合でも `result.images[0].generation_info`（および `embed_image_metadata: true` 時の PNG メタデータ）から取得可能。

### 主なエラー例

| HTTP / 状態 | 応答例・意味 |
| --- | --- |
| `400 Bad Request` | パラメータ不正、またはモデル選択不正（`code: "invalid_model_config"`） |
| `401 Unauthorized` | API キー不一致: `{"error":{"code":401,"message":"Invalid API Key","type":"authentication_error"}}` |
| `403 Forbidden` | 許可外 `Origin`: `{"error":"Request origin is not allowed"}` |
| `429 Too Many Requests` | ジョブキュー満杯（`--max-pending-jobs` 超過） |
| `503 Service Unavailable` | モデル未構成: `{"error":"No current model is configured","code":"model_not_loaded"}` |
| ジョブ `status: "failed"` | `error: {"code":"generation_failed","message":"generate_image returned empty results"}` |

## 3. SDXL と Anima の対応差

### 重み記法

- SDXL・Anima ともに `parse_prompt_attention()` を使用し、以下を解釈する:
  - `(tag)`: ×1.1
  - `[tag]`: ÷1.1
  - `(tag:1.2)`: 数値倍率指定（符号付き浮動小数点数を受理）
  - リテラル括弧は `\(` `\)` `\[` `\]` でエスケープが必要
  - `BREAK` は区切りトークン扱い
- **Anima 固有の差**（`AnimaConditioner::tokenize`）:
  - Qwen3 側トークンの重みは一律 `1.0` に固定され、**T5 側トークンにのみ重みが適用される**。
  - SDXL は CLIP 全体に重みが適用される。
- **NovelAI 記法からの変換方針（#267 向け）**:
  - `1.2::tag::` / `{tag}` / `[tag]` を `(tag:w)` 形式へ変換し、タグ内の `(` `)` `[` `]` はエスケープする。
  - ローカル選択時は `prefixFurryDataset`（`fur dataset, ` 自動付与）を無効化する。
  - 負の重み（`-1::tag::`）の扱い（0 クランプ・除外・ネガティブ移動等）は #267 で仕様を確定する。

### サイズ

- サーバー上限: 1 辺 16384px、既定最大画素数 33,554,432px。
- レシピ定義:
  - **SDXL（`sdxl-checkpoint.json`）**: `size_multiple: 64`、既定 `1024×1024`
  - **Anima（`anima.json`）**: `size_multiple` 未指定（Web UI 既定 `8`）、既定 `1024×1024`
- `nai-tagdeck` 側ではローカル選択時に NovelAI 無料枠制約（`isValidFreeSize`）をバイパスし、64 の倍数（または `capabilities` / レシピ準拠）で安全に指定できるようにする。

### サンプラー

`stable-diffusion.cpp` は以下の 21 種をサポートする（`src/core/option_types.cpp`）:

`euler`, `euler_a`, `heun`, `dpm2`, `dpm++2s_a`, `dpm++2m`, `dpm++2mv2`, `ipndm`, `ipndm_v`, `lcm`, `ddim_trailing`, `tcd`, `res_multistep`, `res_2s`, `er_sde`, `euler_cfg_pp`, `euler_a_cfg_pp`, `euler_ge`, `dpm++2m_sde`, `dpm++2m_sde_bt`, `lms`

- **レシピ既定**:
  - SDXL: 既定 CFG `5` / `20` steps（`clip_skip`, `shifted_timestep` 対応）
  - Anima: 既定 `euler` / CFG `4` / `20` steps（`flow_shift` 対応）。Anima Turbo は `euler` / CFG `1` / `8〜12` steps。
- **`nai-tagdeck` 既存 6 種との対応表**:

| `nai-tagdeck`（NovelAI） | `sd-server`（`sample_method`） | 備考 |
| --- | --- | --- |
| `k_euler_ancestral` | `euler_a` | 1:1 対応 |
| `k_euler` | `euler` | 1:1 対応（Anima 既定） |
| `k_dpmpp_2s_ancestral` | `dpm++2s_a` | 1:1 対応 |
| `k_dpmpp_2m_sde` | `dpm++2m_sde` | 1:1 対応 |
| `k_dpmpp_2m` | `dpm++2m` | 1:1 対応 |
| `k_dpmpp_sde` | `dpm++2m_sde`（フォールバック） | 完全一致なし |

### ノイズスケジュール（スケジューラー）

`stable-diffusion.cpp` は以下の 17 種＋別名 `normal`（`discrete` と同義）をサポートする:

`discrete` (`normal`), `karras`, `exponential`, `ays`, `gits`, `sgm_uniform`, `simple`, `smoothstep`, `kl_optimal`, `lcm`, `bong_tangent`, `ltx2`, `logit_normal`, `flux2`, `flux`, `beta`, `llada_image`

- **`nai-tagdeck` 既存 3 種との対応表**:

| `nai-tagdeck`（NovelAI） | `sd-server`（`scheduler`） | 備考 |
| --- | --- | --- |
| `karras` | `karras` | 1:1 対応 |
| `exponential` | `exponential` | 1:1 対応 |
| `polyexponential` | `karras`（または `discrete` へフォールバック） | 非対応 |

## 4. ブラウザ接続可否と採用構成

### 開発環境（`npm run dev` / `http://localhost:5173`）

- **CSP**: `vite.config.ts` の `cspPlugin` は `apply: 'build'` のため開発時は適用されない。
- **CORS**: `http://localhost:5173` → `http://127.0.0.1:8368` は別オリジンのため、未設定では `sd-server` が `403` を返す。
  - `sd-server --cors-origins http://localhost:5173` を指定するか、Vite の `server.proxy` で `/sdcpp` を `http://127.0.0.1:8368` に転送すれば接続できる。

### HTTPS 配信環境（本番ビルド）

- **CSP**: 現行の `vite.config.ts`（`CSP_DIRECTIVES`）および `deploy/htaccess.example` は `connect-src 'self' https://image.novelai.net` のみ許可しているため、そのままではループバックへの `fetch()` がブロックされる。直接接続を許可する場合は `http://127.0.0.1:* http://localhost:*` 等の追加が必要。
- **CORS**: `examples/server/server_access.cpp` は `--cors-origins https://<配信オリジン>` 指定時に `Access-Control-Allow-Origin` / `Access-Control-Allow-Methods` / `Access-Control-Allow-Headers` とプリフライト `OPTIONS`（`204`）を返す。`Cross-Origin-Resource-Policy: same-origin` が常に付与されるが、`fetch()` で取得した `b64_json` を `Blob` → `blob:` URL 化する構成なら影響しない。
- **Mixed Content / Private Network Access（PNA）**:
  - `server_access.cpp` は **`Access-Control-Allow-Private-Network: true` を返していない**。Chrome / Edge の PNA プリフライトやローカルネットワークアクセス権限が厳格に働く環境では、HTTPS 公開サイト → `http://127.0.0.1:8368` がブロックされるリスクがある。
  - Safari では HTTPS ページからの HTTP ループバック接続が Mixed Content としてブロックされるケースがある。

### 採用する構成方針

1. **開発環境**: Vite の `server.proxy` または `sd-server --cors-origins http://localhost:5173` を使用する。
2. **ローカル生成の本番利用（推奨）**: `nai-tagdeck` をローカル配信（`npm run preview` 等のローカル HTTP）で開くか、ユーザー側でローカル HTTPS リバースプロキシを経由する構成を標準案内とする。
3. **HTTPS 公開サイトからの直接ループバック接続**: #270 で実ブラウザ検証を行った上で、`connect-src` 拡張の是非と `--cors-origins` 設定手順・ブラウザ別制約を確定する。

## 5. 未検証事項（実機確認が必要）

- [ ] 実 GPU 環境での `sd-server` 起動と、SDXL / Anima 実モデルによる `POST /sdcpp/v1/img_gen` 1 枚生成
- [ ] `result.images[0].generation_info` の実出力フォーマットと、`seed: -1` 指定時の `seed` パース確認
- [ ] 実ブラウザ（Chrome / Edge / Firefox / Safari）での、開発環境および HTTPS 配信環境 → `http://127.0.0.1:8368` 接続時の CSP・CORS・Mixed Content・Private Network Access（ローカルネットワークアクセス権限）の実測

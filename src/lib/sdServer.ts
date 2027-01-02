import {
  DEFAULT_GENERATION,
  normalizeSeed,
  SEED_MAX,
  SIZE_PRESETS,
  type GenerationSettings,
  type SizeInput,
} from './generation';
import type { ImageResult } from './generationProvider';
import type { LocalPromptModel } from './localPrompt';
import { randomSeed, sanitizeErrorMessage, sniffImageType } from './novelai';

/** sd-server の既定エンドポイント（docs/sd-server-api.md 準拠）。 */
export const DEFAULT_SD_SERVER_URL = 'http://127.0.0.1:8368';

/** ジョブ全体の既定タイムアウト（ローカル 1024×1024 生成を想定して 5 分）。 */
export const SD_SERVER_REQUEST_TIMEOUT_MS = 300_000;

/** ジョブ状態ポーリングの既定間隔（ミリ秒）。 */
export const SD_SERVER_POLL_INTERVAL_MS = 500;

/** キャンセル通知リクエストのタイムアウト（ミリ秒）。 */
const SD_SERVER_CANCEL_TIMEOUT_MS = 5_000;

/** sd-server 側のサイズ・ステップ制限（NovelAI の無料枠制限とは独立）。 */
export const SD_SERVER_LIMITS = {
  minSide: 64,
  maxSide: 16_384,
  maxPixels: 33_554_432,
  sizeStep: 64,
  minSteps: 1,
  maxSteps: 150,
  minCfg: 0,
  maxCfg: 100,
  batchCount: 1,
} as const;

export const SD_SERVER_DEFAULT_SIZE = { width: 1024, height: 1024 } as const;

/** stable-diffusion.cpp がサポートする 21 種のサンプラー（docs/sd-server-api.md 準拠）。 */
export const SD_SERVER_SAMPLERS = [
  'euler',
  'euler_a',
  'heun',
  'dpm2',
  'dpm++2s_a',
  'dpm++2m',
  'dpm++2mv2',
  'ipndm',
  'ipndm_v',
  'lcm',
  'ddim_trailing',
  'tcd',
  'res_multistep',
  'res_2s',
  'er_sde',
  'euler_cfg_pp',
  'euler_a_cfg_pp',
  'euler_ge',
  'dpm++2m_sde',
  'dpm++2m_sde_bt',
  'lms',
] as const;

export type SdServerSampler = (typeof SD_SERVER_SAMPLERS)[number];

/** stable-diffusion.cpp がサポートする 18 種のスケジューラー（docs/sd-server-api.md 準拠）。 */
export const SD_SERVER_SCHEDULERS = [
  'discrete',
  'normal',
  'karras',
  'exponential',
  'ays',
  'gits',
  'sgm_uniform',
  'simple',
  'smoothstep',
  'kl_optimal',
  'lcm',
  'bong_tangent',
  'ltx2',
  'logit_normal',
  'flux2',
  'flux',
  'beta',
  'llada_image',
] as const;

export type SdServerScheduler = (typeof SD_SERVER_SCHEDULERS)[number];

const SD_SERVER_SAMPLER_SET: ReadonlySet<string> = new Set(SD_SERVER_SAMPLERS);
const SD_SERVER_SCHEDULER_SET: ReadonlySet<string> = new Set(SD_SERVER_SCHEDULERS);

const NOVELAI_TO_SD_SERVER_SAMPLER: Readonly<Record<string, SdServerSampler>> = {
  k_euler_ancestral: 'euler_a',
  k_euler: 'euler',
  k_dpmpp_2s_ancestral: 'dpm++2s_a',
  k_dpmpp_2m_sde: 'dpm++2m_sde',
  k_dpmpp_2m: 'dpm++2m',
  k_dpmpp_sde: 'dpm++2m_sde',
};

const SD_SERVER_TO_APP_SAMPLER: Readonly<Partial<Record<SdServerSampler, string>>> = {
  euler_a: 'k_euler_ancestral',
  euler: 'k_euler',
  'dpm++2s_a': 'k_dpmpp_2s_ancestral',
  'dpm++2m_sde': 'k_dpmpp_2m_sde',
  'dpm++2m': 'k_dpmpp_2m',
};

const NOVELAI_TO_SD_SERVER_SCHEDULER: Readonly<Record<string, SdServerScheduler>> = {
  karras: 'karras',
  exponential: 'exponential',
  polyexponential: 'karras',
};

export interface SdServerImgGenRequest {
  prompt: string;
  negative_prompt: string;
  width: number;
  height: number;
  seed: number;
  batch_count: 1;
  embed_image_metadata: true;
  output_format: 'png';
  sample_params: {
    sample_method: SdServerSampler;
    scheduler: SdServerScheduler;
    sample_steps: number;
    guidance: {
      txt_cfg: number;
    };
  };
}

export interface SdServerRequestOptions {
  baseUrl?: string;
  /** sd-server 自身が `--api-key` で起動されている場合のみ指定する（NovelAI トークンは渡さない）。 */
  apiKey?: string;
  timeoutMs?: number;
  pollIntervalMs?: number;
  fetchImpl?: typeof fetch;
}

export class SdServerError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'SdServerError';
  }
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function roundSdServerSide(n: number): number {
  const step = SD_SERVER_LIMITS.sizeStep;
  return Math.round(n / step) * step;
}

function clampSdServerSide(n: number): number {
  return Math.min(SD_SERVER_LIMITS.maxSide, Math.max(SD_SERVER_LIMITS.minSide, n));
}

/**
 * sd-server 向けの寸法を解決する。
 * NovelAI の無料枠制限（1024×1024 上限など）は適用せず、sd-server の上限範囲内で 64 の倍数にそろえる。
 */
export function resolveSdServerSize(input: SizeInput): { width: number; height: number } {
  if (input.size !== 'custom') {
    const preset = SIZE_PRESETS.find((s) => s.key === input.size) ?? SIZE_PRESETS[0]!;
    return { width: preset.width, height: preset.height };
  }
  const fallback = SD_SERVER_DEFAULT_SIZE;
  const width =
    typeof input.customWidth === 'number' && Number.isFinite(input.customWidth)
      ? clampSdServerSide(roundSdServerSide(input.customWidth))
      : fallback.width;
  const height =
    typeof input.customHeight === 'number' && Number.isFinite(input.customHeight)
      ? clampSdServerSide(roundSdServerSide(input.customHeight))
      : fallback.height;
  if (width * height <= SD_SERVER_LIMITS.maxPixels) return { width, height };
  const scale = Math.sqrt(SD_SERVER_LIMITS.maxPixels / (width * height));
  const step = SD_SERVER_LIMITS.sizeStep;
  const shrunkW = Math.max(SD_SERVER_LIMITS.minSide, Math.floor((width * scale) / step) * step);
  const shrunkH = Math.max(SD_SERVER_LIMITS.minSide, Math.floor((height * scale) / step) * step);
  if (shrunkW * shrunkH <= SD_SERVER_LIMITS.maxPixels) {
    return { width: shrunkW, height: shrunkH };
  }
  return fallback;
}

/** NovelAI サンプラー名または sd-server ネイティブ名を `sample_method` へ変換する。 */
export function mapSamplerToSdServer(sampler: string, model: LocalPromptModel = 'sdxl'): SdServerSampler {
  const trimmed = sampler.trim();
  const mapped = NOVELAI_TO_SD_SERVER_SAMPLER[trimmed];
  if (mapped) return mapped;
  if (SD_SERVER_SAMPLER_SET.has(trimmed)) return trimmed as SdServerSampler;
  return model === 'anima' ? 'euler' : 'euler_a';
}

/** `sd-server` のサンプラー名をアプリ履歴・取り込み互換のサンプラー名へ戻す（非対応のネイティブ名はそのまま保持）。 */
export function mapSdServerSamplerToApp(sampler: SdServerSampler): string {
  return SD_SERVER_TO_APP_SAMPLER[sampler] ?? sampler;
}

/** NovelAI ノイズスケジュール名または sd-server ネイティブ名を `scheduler` へ変換する。 */
export function mapSchedulerToSdServer(noiseSchedule: string): SdServerScheduler {
  const trimmed = noiseSchedule.trim();
  const mapped = NOVELAI_TO_SD_SERVER_SCHEDULER[trimmed];
  if (mapped) return mapped;
  if (SD_SERVER_SCHEDULER_SET.has(trimmed)) return trimmed as SdServerScheduler;
  return 'karras';
}

export function normalizeSdServerSteps(steps: unknown): number {
  return Math.round(clamp(steps, SD_SERVER_LIMITS.minSteps, SD_SERVER_LIMITS.maxSteps, 20));
}

export function normalizeSdServerCfg(scale: unknown, model: LocalPromptModel = 'sdxl'): number {
  const fallback = model === 'anima' ? 4 : 5;
  return Math.round(clamp(scale, SD_SERVER_LIMITS.minCfg, SD_SERVER_LIMITS.maxCfg, fallback) * 10) / 10;
}

/**
 * 変換済みプロンプトと生成設定から `POST /sdcpp/v1/img_gen` のリクエスト本文を組み立てる。
 * - `seed: -1` は送らず、32-bit 符号なし整数を明示指定する（docs/sd-server-api.md 準拠）。
 * - `batch_count` は常に `1` を指定する。
 */
export function buildSdServerImgGenRequest(input: {
  prompt: string;
  negativePrompt: string;
  settings: GenerationSettings;
  seed?: number;
  model?: LocalPromptModel;
}): SdServerImgGenRequest {
  const model = input.model ?? 'sdxl';
  const { width, height } = resolveSdServerSize(input.settings);
  const resolvedSeed =
    input.seed !== undefined
      ? (normalizeSeed(input.seed) ?? randomSeed())
      : (normalizeSeed(input.settings.seed) ?? randomSeed());
  return {
    prompt: input.prompt,
    negative_prompt: input.negativePrompt,
    width,
    height,
    seed: resolvedSeed,
    batch_count: SD_SERVER_LIMITS.batchCount,
    embed_image_metadata: true,
    output_format: 'png',
    sample_params: {
      sample_method: mapSamplerToSdServer(input.settings.sampler ?? DEFAULT_GENERATION.sampler, model),
      scheduler: mapSchedulerToSdServer(input.settings.noiseSchedule ?? DEFAULT_GENERATION.noiseSchedule),
      sample_steps: normalizeSdServerSteps(input.settings.steps),
      guidance: {
        txt_cfg: normalizeSdServerCfg(input.settings.scale, model),
      },
    },
  };
}

/**
 * `generation_info`（DGL スクリプト形式）から 32-bit 範囲内の `seed` を抽出する。
 * 64-bit 乱数など `SEED_MAX` を超える値や欠落時は `undefined` を返す。
 */
export function parseSeedFromGenerationInfo(generationInfo: unknown): number | undefined {
  if (typeof generationInfo !== 'string' || !generationInfo.trim()) return undefined;
  const match = /\bseed\s*=\s*(\d+)\b/.exec(generationInfo);
  if (!match) return undefined;
  try {
    const value = BigInt(match[1]!);
    if (value < 0n || value > BigInt(SEED_MAX)) return undefined;
    return Number(value);
  } catch {
    return undefined;
  }
}

function base64ToBytes(b64: string): Uint8Array {
  const normalized = b64.replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
  if (!normalized) {
    throw new SdServerError(0, '応答の画像データが不正です');
  }
  let bin: string;
  try {
    bin = atob(normalized);
  } catch {
    throw new SdServerError(0, '応答の画像データを読み取れませんでした');
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * `sd-server` 完了ジョブの `result` から `ImageResult[]` を抽出する。
 * base64 不正・非画像データ・画像 0 件の場合は `SdServerError` を送出する。
 */
export function extractSdServerImages(result: unknown): ImageResult[] {
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new SdServerError(0, '応答に画像が含まれていませんでした');
  }
  const rawImages = (result as { images?: unknown }).images;
  if (!Array.isArray(rawImages) || rawImages.length === 0) {
    throw new SdServerError(0, '応答に画像が含まれていませんでした');
  }
  const out: ImageResult[] = [];
  for (const item of rawImages) {
    if (!item || typeof item !== 'object') {
      throw new SdServerError(0, '応答の画像データが不正です');
    }
    const { b64_json: b64Json, generation_info: generationInfo, seed: directSeed } = item as {
      b64_json?: unknown;
      generation_info?: unknown;
      seed?: unknown;
    };
    if (typeof b64Json !== 'string' || !b64Json.trim()) {
      throw new SdServerError(0, '応答の画像データが不正です');
    }
    const bytes = base64ToBytes(b64Json);
    const mime = sniffImageType(bytes);
    if (!mime) {
      throw new SdServerError(0, '応答の画像データが不正です');
    }
    const parsedDirectSeed =
      typeof directSeed === 'number' &&
      Number.isInteger(directSeed) &&
      directSeed >= 0 &&
      directSeed <= SEED_MAX
        ? directSeed
        : undefined;
    const seed = parsedDirectSeed ?? parseSeedFromGenerationInfo(generationInfo);
    out.push(seed !== undefined ? { blob: new Blob([bytes as BlobPart], { type: mime }), seed } : { blob: new Blob([bytes as BlobPart], { type: mime }) });
  }
  return out;
}

export function normalizeSdServerBaseUrl(rawUrl: string | undefined): string {
  const candidate = (rawUrl ?? DEFAULT_SD_SERVER_URL).trim();
  if (!candidate) throw new SdServerError(0, 'sd-server の接続先 URL を指定してください');
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new SdServerError(0, 'sd-server の接続先 URL の形式が正しくありません');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SdServerError(0, 'sd-server の接続先 URL は http:// または https:// で指定してください');
  }
  return parsed.toString().replace(/\/+$/, '');
}

function createAbortError(signal?: AbortSignal): unknown {
  if (signal?.reason !== undefined) return signal.reason;
  if (typeof DOMException !== 'undefined') return new DOMException('Aborted', 'AbortError');
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

function createTimeoutError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  }
  const err = new Error('The operation was aborted due to timeout');
  err.name = 'TimeoutError';
  return err;
}

function isTimeoutError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'TimeoutError'
  );
}

function createScopedSignal(
  userSignal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal | undefined; cleanup: () => void } {
  if (!(timeoutMs > 0)) return { signal: userSignal, cleanup: () => {} };

  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    if (!userSignal) return { signal: timeoutSignal, cleanup: () => {} };
    if (typeof AbortSignal.any === 'function') {
      return { signal: AbortSignal.any([userSignal, timeoutSignal]), cleanup: () => {} };
    }
  }

  const controller = new AbortController();
  const onUserAbort = () => controller.abort(createAbortError(userSignal));
  if (userSignal) {
    if (userSignal.aborted) {
      controller.abort(createAbortError(userSignal));
      return { signal: controller.signal, cleanup: () => {} };
    }
    userSignal.addEventListener('abort', onUserAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(createTimeoutError()), timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      userSignal?.removeEventListener('abort', onUserAbort);
    },
  };
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(createAbortError(signal));
  if (ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError(signal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function extractSdServerErrorDetail(data: unknown): { message: string; code?: string } {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { message: '' };
  const record = data as Record<string, unknown>;
  const topCode = typeof record.code === 'string' ? record.code : undefined;
  if (typeof record.error === 'string' && record.error.trim()) {
    return { message: sanitizeErrorMessage(record.error), code: topCode };
  }
  if (record.error && typeof record.error === 'object' && !Array.isArray(record.error)) {
    const nested = record.error as Record<string, unknown>;
    const nestedCode = typeof nested.code === 'string' ? nested.code : topCode;
    const nestedMessage = typeof nested.message === 'string' ? sanitizeErrorMessage(nested.message) : '';
    if (nestedMessage) return { message: nestedMessage, code: nestedCode };
  }
  if (typeof record.message === 'string' && record.message.trim()) {
    return { message: sanitizeErrorMessage(record.message), code: topCode };
  }
  return { message: '', code: topCode };
}

async function readSdServerError(res: Response, signal?: AbortSignal): Promise<{ message: string; code?: string }> {
  if (signal?.aborted) throw createAbortError(signal);
  let text: string;
  try {
    text = await res.text();
  } catch (err) {
    if (signal?.aborted) throw createAbortError(signal);
    if (isTimeoutError(err)) throw err;
    return { message: '' };
  }
  try {
    const parsed: unknown = JSON.parse(text);
    const extracted = extractSdServerErrorDetail(parsed);
    if (extracted.message || extracted.code) return extracted;
  } catch {
    // JSON でなければ本文を使う
  }
  const trimmed = text.trim();
  const contentType = res.headers?.get('content-type') ?? '';
  if (contentType.includes('text/html') || trimmed.startsWith('<')) return { message: '' };
  return { message: sanitizeErrorMessage(trimmed) };
}

function buildHeaders(apiKey: string | undefined, withJsonBody: boolean): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (withJsonBody) headers['Content-Type'] = 'application/json';
  const trimmedKey = apiKey?.trim();
  if (trimmedKey) headers.Authorization = `Bearer ${trimmedKey}`;
  return headers;
}

function resolvePollUrl(baseUrl: string, jobId: string, pollUrl: unknown): string {
  if (typeof pollUrl === 'string' && pollUrl.startsWith('/') && !pollUrl.startsWith('//')) {
    return `${baseUrl}${pollUrl}`;
  }
  return `${baseUrl}/sdcpp/v1/jobs/${encodeURIComponent(jobId)}`;
}

async function notifyJobCancel(
  fetchImpl: typeof fetch,
  baseUrl: string,
  jobId: string,
  apiKey: string | undefined,
): Promise<void> {
  const { signal, cleanup } = createScopedSignal(undefined, SD_SERVER_CANCEL_TIMEOUT_MS);
  try {
    await fetchImpl(`${baseUrl}/sdcpp/v1/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
      headers: buildHeaders(apiKey, false),
      signal,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    // キャンセル通知の失敗は呼び出し元の中断処理を妨げない
  } finally {
    cleanup();
  }
}

interface SdServerJobResponse {
  id?: unknown;
  status?: unknown;
  poll_url?: unknown;
  result?: unknown;
  error?: unknown;
}

async function parseJsonObject(res: Response, signal?: AbortSignal): Promise<SdServerJobResponse> {
  if (signal?.aborted) throw createAbortError(signal);
  const parsed: unknown = await res.json();
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new SdServerError(0, 'sd-server の応答を読み取れませんでした');
  }
  return parsed as SdServerJobResponse;
}

/**
 * `sd-server` のネイティブ API（`/sdcpp/v1/img_gen` + `/sdcpp/v1/jobs/{id}`）で 1 枚生成し、`ImageResult[]` を返す。
 */
export async function requestSdServerImages(
  body: SdServerImgGenRequest,
  options: SdServerRequestOptions = {},
  signal?: AbortSignal,
): Promise<ImageResult[]> {
  if (signal?.aborted) throw createAbortError(signal);
  const baseUrl = normalizeSdServerBaseUrl(options.baseUrl);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? SD_SERVER_REQUEST_TIMEOUT_MS;
  const pollIntervalMs = options.pollIntervalMs ?? SD_SERVER_POLL_INTERVAL_MS;
  const { signal: requestSignal, cleanup } = createScopedSignal(signal, timeoutMs);

  let activeJobId: string | null = null;
  let cancelNotified = false;
  const triggerCancelForJob = (jobId: string) => {
    if (!jobId || cancelNotified) return;
    cancelNotified = true;
    void notifyJobCancel(fetchImpl, baseUrl, jobId, options.apiKey);
  };
  const triggerCancelIfNeeded = () => {
    if (activeJobId) triggerCancelForJob(activeJobId);
  };

  // ジョブ投入リクエストは userSignal から分離し、投入受付直後に中断されても
  // 応答 JSON からジョブ ID を読み取って cancel を通知できるようにする
  const { signal: submitSignal, cleanup: cleanupSubmitSignal } = createScopedSignal(undefined, timeoutMs);

  const raceWithRequestSignal = <T>(promise: Promise<T>): Promise<T> => {
    if (!requestSignal) return promise;
    if (requestSignal.aborted) return Promise.reject(createAbortError(requestSignal));
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => reject(createAbortError(requestSignal));
      requestSignal.addEventListener('abort', onAbort, { once: true });
      promise.then(
        (value) => {
          requestSignal.removeEventListener('abort', onAbort);
          resolve(value);
        },
        (err) => {
          requestSignal.removeEventListener('abort', onAbort);
          reject(err);
        },
      );
    });
  };

  try {
    const submitPromise = fetchImpl(`${baseUrl}/sdcpp/v1/img_gen`, {
      method: 'POST',
      headers: buildHeaders(options.apiKey, true),
      body: JSON.stringify(body),
      signal: submitSignal,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });

    // 投入中に中断された場合でも、サーバーが 202 を返していればバックグラウンドで job.id を回収して cancel する
    const parsedSubmitPromise = submitPromise.then(async (res) => {
      if (!res.ok) {
        const err = await readSdServerError(res, submitSignal);
        return { ok: false as const, status: res.status, err };
      }
      const parsedJob = await parseJsonObject(res);
      if (
        requestSignal?.aborted &&
        typeof parsedJob.id === 'string' &&
        parsedJob.id.trim() &&
        parsedJob.status !== 'completed'
      ) {
        triggerCancelForJob(parsedJob.id);
      }
      return { ok: true as const, job: parsedJob };
    });
    // バックグラウンド回収時の未処理 rejection を防ぐ
    parsedSubmitPromise.catch(() => {});

    const submitted = await raceWithRequestSignal(parsedSubmitPromise);
    cleanupSubmitSignal();
    if (!submitted.ok) {
      if (requestSignal?.aborted) throw createAbortError(requestSignal);
      throw new SdServerError(submitted.status, submitted.err.message, submitted.err.code);
    }

    let job = submitted.job;
    if (typeof job.id === 'string' && job.id.trim()) {
      activeJobId = job.id;
    }
    if (requestSignal?.aborted) {
      throw createAbortError(requestSignal);
    }
    if (job.status === 'completed') {
      activeJobId = null;
      return extractSdServerImages(job.result);
    }
    if (!activeJobId) {
      throw new SdServerError(0, 'sd-server の応答にジョブ ID が含まれていませんでした');
    }
    const pollUrl = resolvePollUrl(baseUrl, activeJobId, job.poll_url);

    while (job.status === 'queued' || job.status === 'generating' || job.status === 'running') {
      await sleepWithSignal(pollIntervalMs, requestSignal);
      const pollRes = await fetchImpl(pollUrl, {
        method: 'GET',
        headers: buildHeaders(options.apiKey, false),
        signal: requestSignal,
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      });
      if (!pollRes.ok) {
        const err = await readSdServerError(pollRes, requestSignal);
        if (requestSignal?.aborted) throw createAbortError(requestSignal);
        throw new SdServerError(pollRes.status, err.message, err.code);
      }
      job = await parseJsonObject(pollRes, requestSignal);
    }

    if (job.status === 'completed') {
      activeJobId = null;
      return extractSdServerImages(job.result);
    }
    if (job.status === 'cancelled') {
      activeJobId = null;
      if (signal?.aborted) throw createAbortError(signal);
      const err = extractSdServerErrorDetail({ error: job.error });
      throw new SdServerError(0, err.message || '生成がキャンセルされました', err.code ?? 'cancelled');
    }
    if (job.status === 'failed') {
      activeJobId = null;
      const err = extractSdServerErrorDetail({ error: job.error });
      throw new SdServerError(0, err.message || 'sd-server での生成に失敗しました', err.code ?? 'generation_failed');
    }

    throw new SdServerError(0, 'sd-server の応答を読み取れませんでした');
  } catch (err) {
    if (signal?.aborted || requestSignal?.aborted) {
      triggerCancelIfNeeded();
    }
    if (requestSignal?.aborted && !signal?.aborted && isTimeoutError(requestSignal.reason)) {
      throw requestSignal.reason;
    }
    throw err;
  } finally {
    cleanupSubmitSignal();
    cleanup();
  }
}

/** 画面に表示する sd-server 向けエラー文言。 */
export function describeSdServerError(error: unknown): string {
  if (isTimeoutError(error)) {
    return 'sd-server での生成がタイムアウトしました。時間をおいてもう一度お試しください';
  }
  if (error instanceof SdServerError) {
    const cleanMessage = sanitizeErrorMessage(error.message);
    const detail = cleanMessage ? `（${cleanMessage}）` : '';
    switch (error.status) {
      case 0:
        return cleanMessage || 'sd-server で生成できませんでした';
      case 400:
        return `リクエストの内容が sd-server に受け付けられませんでした${detail}`;
      case 401:
        return `sd-server の認証に失敗しました。API キー設定を確認してください${detail}`;
      case 403:
        return `sd-server へのアクセスが拒否されました。--cors-origins の設定を確認してください${detail}`;
      case 404:
        return `sd-server のエンドポイントまたはジョブが見つかりませんでした${detail}`;
      case 429:
        return `sd-server のジョブキューがいっぱいです。前の生成が終わってからもう一度お試しください${detail}`;
      case 503:
        return `sd-server でモデルが読み込まれていないか、一時的に利用できません（503）${detail}`;
      default:
        return error.status >= 500
          ? `sd-server 側でエラーが起きました（${error.status}）${detail}`
          : `sd-server で生成できませんでした（${error.status}）${detail}`;
    }
  }
  if (error instanceof TypeError) {
    return 'sd-server に接続できませんでした。サーバーの起動状態・URL・CORS 設定を確認してください';
  }
  if (error instanceof SyntaxError) {
    return 'sd-server の応答を読み取れませんでした';
  }
  return `sd-server で生成できませんでした: ${sanitizeErrorMessage(String(error))}`;
}

import type { GenerationProviderId } from '../types';
import { DEFAULT_PARAMS, FREE_LIMITS, isValidFreeSize, type GenerationMode, type GenerationParams } from './novelai';
import {
  SD_SERVER_DEFAULT_SIZE,
  SD_SERVER_LIMITS,
  SD_SERVER_SAMPLERS,
  SD_SERVER_SCHEDULERS,
  SD_SERVER_TO_APP_SAMPLER,
  type SdServerSampler,
} from './sdServerConstants';

export const GENERATION_MODES = [
  { value: 'anime', label: 'アニメ' },
  { value: 'furry', label: 'ケモノ' },
] as const;

export function modeLabel(mode: string): string {
  return GENERATION_MODES.find((m) => m.value === mode)?.label ?? mode;
}

/** どれも Anlas を消費しない範囲（1024×1024 相当以下）のサイズだけを用意する。 */
export const SIZE_PRESETS = [
  { key: 'portrait', label: '縦 832×1216', width: 832, height: 1216 },
  { key: 'landscape', label: '横 1216×832', width: 1216, height: 832 },
  { key: 'square', label: '正方形 1024×1024', width: 1024, height: 1024 },
  { key: 'tall', label: '縦長 768×1344', width: 768, height: 1344 },
  { key: 'wide', label: '横長 1344×768', width: 1344, height: 768 },
] as const;

export type PresetSizeKey = (typeof SIZE_PRESETS)[number]['key'];

export type SizeKey = PresetSizeKey | 'custom';

/** よく使う無料枠拡張候補。すべて 64 の倍数かつ 1,048,576 px 以下。 */
export const CUSTOM_SIZE_SUGGESTIONS = [
  { width: 896, height: 1152 },
  { width: 1152, height: 896 },
  { width: 640, height: 1536 },
  { width: 1536, height: 640 },
  { width: 768, height: 1280 },
  { width: 1280, height: 768 },
] as const;

/** ローカル生成（sd-server）向けのカスタムサイズ候補（NovelAI 無料枠を超える解像度も含む）。 */
export const LOCAL_CUSTOM_SIZE_SUGGESTIONS = [
  { width: 896, height: 1152 },
  { width: 1152, height: 896 },
  { width: 1280, height: 1280 },
  { width: 1024, height: 1536 },
  { width: 1536, height: 1024 },
  { width: 1536, height: 1536 },
] as const;

// V5 で使える値の一覧は公開されていないため、公式UIの既定値を先頭にして V4.5 までの値を並べる
export const SAMPLERS = [
  { value: 'k_euler_ancestral', label: 'Euler Ancestral' },
  { value: 'k_euler', label: 'Euler' },
  { value: 'k_dpmpp_2s_ancestral', label: 'DPM++ 2S Ancestral' },
  { value: 'k_dpmpp_2m_sde', label: 'DPM++ 2M SDE' },
  { value: 'k_dpmpp_2m', label: 'DPM++ 2M' },
  { value: 'k_dpmpp_sde', label: 'DPM++ SDE' },
] as const;

export function samplerLabel(sampler: string): string {
  return SAMPLERS.find((s) => s.value === sampler)?.label ?? sampler;
}

export const NOISE_SCHEDULES = ['karras', 'exponential', 'polyexponential'] as const;

export const LOCAL_ALLOWED_SAMPLERS: readonly string[] = [
  ...SAMPLERS.map((s) => s.value),
  ...SD_SERVER_SAMPLERS,
];

export const LOCAL_ALLOWED_SCHEDULERS: readonly string[] = [
  ...NOISE_SCHEDULES,
  ...SD_SERVER_SCHEDULERS,
];

export const STEPS_MIN = 1;
/** NovelAI Image API のステップ数上限（28 を超えると Opus プランでも Anlas を消費する）。 */
export const STEPS_MAX = 50;
export const SCALE_MIN = 0;
/** NovelAI Image API で指定可能なプロンプトガイダンス（スケール）上限。 */
export const SCALE_MAX = 100;
export const CFG_RESCALE_MAX = 1;
export const SEED_MAX = 4_294_967_295;

export interface GenerationSettings {
  mode: GenerationMode;
  size: SizeKey;
  /** size === 'custom' のときのみ保持する。64 の倍数（NovelAI 時は無料枠内、ローカル時は sd-server 上限内）。 */
  customWidth?: number;
  customHeight?: number;
  steps: number;
  scale: number;
  sampler: string;
  noiseSchedule: string;
  /** null ならランダム。 */
  seed: number | null;
  cfgRescale: number;
  dynamicThresholding: boolean;
}

export const DEFAULT_GENERATION: GenerationSettings = {
  mode: 'anime',
  size: 'portrait',
  steps: DEFAULT_PARAMS.steps,
  scale: DEFAULT_PARAMS.scale,
  sampler: DEFAULT_PARAMS.sampler,
  noiseSchedule: DEFAULT_PARAMS.noiseSchedule,
  seed: null,
  cfgRescale: DEFAULT_PARAMS.cfgRescale,
  dynamicThresholding: DEFAULT_PARAMS.dynamicThresholding,
};

export function isDefaultGeneration(g: GenerationSettings): boolean {
  return (
    g.mode === DEFAULT_GENERATION.mode &&
    g.size === DEFAULT_GENERATION.size &&
    g.customWidth === undefined &&
    g.customHeight === undefined &&
    g.steps === DEFAULT_GENERATION.steps &&
    g.scale === DEFAULT_GENERATION.scale &&
    g.sampler === DEFAULT_GENERATION.sampler &&
    g.noiseSchedule === DEFAULT_GENERATION.noiseSchedule &&
    g.seed === DEFAULT_GENERATION.seed &&
    g.cfgRescale === DEFAULT_GENERATION.cfgRescale &&
    g.dynamicThresholding === DEFAULT_GENERATION.dynamicThresholding
  );
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

export function normalizeSteps(n: unknown, provider: GenerationProviderId = 'novelai'): number {
  const { maxSteps } = getGenerationRules(provider);
  return Math.round(clamp(n, STEPS_MIN, maxSteps, DEFAULT_GENERATION.steps));
}

export function normalizeScale(n: unknown): number {
  return Math.round(clamp(n, SCALE_MIN, SCALE_MAX, DEFAULT_GENERATION.scale) * 10) / 10;
}

export function normalizeCfgRescale(n: unknown): number {
  return Math.round(clamp(n, 0, CFG_RESCALE_MAX, DEFAULT_GENERATION.cfgRescale) * 100) / 100;
}

export function normalizeSeed(n: unknown): number | null {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return Math.trunc(Math.min(SEED_MAX, Math.max(0, n)));
}

export { isValidFreeSize } from './novelai';

interface SizeLimits {
  readonly minSide: number;
  readonly maxSide: number;
  readonly maxPixels: number;
  readonly sizeStep: number;
}

interface GenerationRules {
  readonly limits: SizeLimits;
  readonly maxSteps: number;
  readonly samplers: readonly string[];
  readonly schedules: readonly string[];
  readonly fitSize: (width: unknown, height: unknown) => { width: number; height: number };
}

function limitsFor(provider: GenerationProviderId): SizeLimits {
  return getGenerationRules(provider).limits;
}

function roundStep(n: number, step: number): number {
  return Math.round(n / step) * step;
}

function clampSide(n: number, limits: SizeLimits): number {
  return Math.min(limits.maxSide, Math.max(limits.minSide, n));
}

function fitSizeWithLimits(
  width: unknown,
  height: unknown,
  limits: SizeLimits,
  fallback: { width: number; height: number },
): { width: number; height: number } {
  const w = typeof width === 'number' && Number.isFinite(width)
    ? clampSide(roundStep(width, limits.sizeStep), limits)
    : fallback.width;
  const h = typeof height === 'number' && Number.isFinite(height)
    ? clampSide(roundStep(height, limits.sizeStep), limits)
    : fallback.height;
  if (w * h <= limits.maxPixels) return { width: w, height: h };
  const scale = Math.sqrt(limits.maxPixels / (w * h));
  const step = limits.sizeStep;
  const shrunkW = Math.max(limits.minSide, Math.floor((w * scale) / step) * step);
  const shrunkH = Math.max(limits.minSide, Math.floor((h * scale) / step) * step);
  if (shrunkW * shrunkH <= limits.maxPixels && shrunkW >= limits.minSide && shrunkH >= limits.minSide) {
    return { width: shrunkW, height: shrunkH };
  }
  return fallback;
}

/**
 * 不正値・非 64 倍数・無料枠超過データを安全に補正する。
 * 64 の倍数丸め・辺クランプ後、画素数が超えるなら縦横比を保ちつつ縮小して
 * 64 の倍数に切り下げ、それでも収まらなければ既定サイズへフォールバックする。
 */
export function fitFreeSize(width: unknown, height: unknown): { width: number; height: number } {
  return fitSizeWithLimits(width, height, FREE_LIMITS, {
    width: SIZE_PRESETS[0]!.width,
    height: SIZE_PRESETS[0]!.height,
  });
}

/**
 * ローカル生成（sd-server）向けのカスタム寸法補正。
 * NovelAI の無料枠制限は適用せず、sd-server の上限範囲内で 64 の倍数にそろえる。
 */
/** sd-server の生成でそのまま使えるカスタム寸法か（64 の倍数、最小〜最大範囲内）。 */
export function isValidLocalSize(width: unknown, height: unknown): boolean {
  if (typeof width !== 'number' || typeof height !== 'number') return false;
  if (!Number.isInteger(width) || !Number.isInteger(height)) return false;
  return (
    width >= SD_SERVER_LIMITS.minSide &&
    width <= SD_SERVER_LIMITS.maxSide &&
    height >= SD_SERVER_LIMITS.minSide &&
    height <= SD_SERVER_LIMITS.maxSide &&
    width * height <= SD_SERVER_LIMITS.maxPixels &&
    width % SD_SERVER_LIMITS.sizeStep === 0 &&
    height % SD_SERVER_LIMITS.sizeStep === 0
  );
}

export function fitLocalSize(width: unknown, height: unknown): { width: number; height: number } {
  return fitSizeWithLimits(width, height, SD_SERVER_LIMITS, {
    width: SD_SERVER_DEFAULT_SIZE.width,
    height: SD_SERVER_DEFAULT_SIZE.height,
  });
}

const NOVELAI_ALLOWED_SAMPLERS: readonly string[] = SAMPLERS.map((s) => s.value);

const GENERATION_RULES: Record<GenerationProviderId, GenerationRules> = {
  novelai: {
    limits: FREE_LIMITS,
    maxSteps: STEPS_MAX,
    samplers: NOVELAI_ALLOWED_SAMPLERS,
    schedules: NOISE_SCHEDULES,
    fitSize: fitFreeSize,
  },
  'sd-server': {
    limits: SD_SERVER_LIMITS,
    maxSteps: SD_SERVER_LIMITS.maxSteps,
    samplers: LOCAL_ALLOWED_SAMPLERS,
    schedules: LOCAL_ALLOWED_SCHEDULERS,
    fitSize: fitLocalSize,
  },
};

function getGenerationRules(provider: GenerationProviderId): GenerationRules {
  return GENERATION_RULES[provider];
}

/**
 * UI で片辺を編集したときに使う。編集した辺を優先して 64 の倍数へ丸め・クランプし、
 * プロバイダの上限を超える場合のみもう一方の辺を自動調整する。
 */
export function adjustCustomWidth(
  nextWidth: number,
  currentHeight: number,
  provider: GenerationProviderId = 'novelai',
): { width: number; height: number } {
  const limits = limitsFor(provider);
  const width = clampSide(roundStep(Number.isFinite(nextWidth) ? nextWidth : limits.minSide, limits.sizeStep), limits);
  const height = clampSide(
    roundStep(Number.isFinite(currentHeight) ? currentHeight : SIZE_PRESETS[0]!.height, limits.sizeStep),
    limits,
  );
  if (width * height <= limits.maxPixels) return { width, height };
  const adjusted = Math.max(
    limits.minSide,
    Math.floor(limits.maxPixels / width / limits.sizeStep) * limits.sizeStep,
  );
  return { width, height: Math.min(limits.maxSide, adjusted) };
}

export function adjustCustomHeight(
  currentWidth: number,
  nextHeight: number,
  provider: GenerationProviderId = 'novelai',
): { width: number; height: number } {
  const limits = limitsFor(provider);
  const height = clampSide(roundStep(Number.isFinite(nextHeight) ? nextHeight : limits.minSide, limits.sizeStep), limits);
  const width = clampSide(
    roundStep(Number.isFinite(currentWidth) ? currentWidth : SIZE_PRESETS[0]!.width, limits.sizeStep),
    limits,
  );
  if (width * height <= limits.maxPixels) return { width, height };
  const adjusted = Math.max(
    limits.minSide,
    Math.floor(limits.maxPixels / height / limits.sizeStep) * limits.sizeStep,
  );
  return { width: Math.min(limits.maxSide, adjusted), height };
}

export type SizeInput = Pick<GenerationSettings, 'size' | 'customWidth' | 'customHeight'>;

/** 生成設定から実効の寸法を返す。プリセット時はプリセット寸法、カスタム時は補正済みのカスタム寸法。 */
export function resolveSize(
  g: SizeInput,
  provider: GenerationProviderId = 'novelai',
): { width: number; height: number } {
  if (g.size === 'custom') {
    return getGenerationRules(provider).fitSize(g.customWidth, g.customHeight);
  }
  const preset = SIZE_PRESETS.find((s) => s.key === g.size) ?? SIZE_PRESETS[0]!;
  return { width: preset.width, height: preset.height };
}

/** 生成設定のサイズ表示。プリセット時はプリセットラベル、カスタム時は `カスタム WxH`。 */
export function sizeLabel(g: SizeInput, provider: GenerationProviderId = 'novelai'): string {
  if (g.size === 'custom') {
    const { width, height } = resolveSize(g, provider);
    return `カスタム ${width}×${height}`;
  }
  return SIZE_PRESETS.find((s) => s.key === g.size)?.label ?? g.size;
}

/**
 * ピクトグラムと生成パネルのサイズ選択で共通の変更パッチ。
 * カスタムは現在の実効寸法で入る。どちらを操作しても同じ状態が変わる。
 */
export function sizeChangePatch(
  g: SizeInput,
  next: SizeKey,
  provider: GenerationProviderId = 'novelai',
): Partial<GenerationSettings> {
  if (next === 'custom') {
    const { width, height } = resolveSize(g, provider);
    return { size: 'custom', customWidth: width, customHeight: height };
  }
  return { size: next };
}

export function normalizeGeneration(
  raw: unknown,
  provider: GenerationProviderId = 'novelai',
): GenerationSettings {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(v as T) ? (v as T) : fallback;
  const size = pick(r.size, [...SIZE_PRESETS.map((s) => s.key), 'custom' as const], DEFAULT_GENERATION.size);
  const rules = getGenerationRules(provider);
  const rawSampler =
    provider === 'novelai' && typeof r.sampler === 'string'
      ? (SD_SERVER_TO_APP_SAMPLER[r.sampler as SdServerSampler] ?? r.sampler)
      : r.sampler;
  const base: GenerationSettings = {
    mode: pick(r.mode, GENERATION_MODES.map((m) => m.value), DEFAULT_GENERATION.mode),
    size,
    steps: normalizeSteps(r.steps, provider),
    scale: normalizeScale(r.scale),
    sampler: pick(rawSampler, rules.samplers, DEFAULT_GENERATION.sampler),
    noiseSchedule: pick(r.noiseSchedule, rules.schedules, DEFAULT_GENERATION.noiseSchedule),
    seed: normalizeSeed(r.seed),
    cfgRescale: normalizeCfgRescale(r.cfgRescale),
    dynamicThresholding: r.dynamicThresholding === true,
  };
  if (size === 'custom') {
    const fitted = rules.fitSize(r.customWidth, r.customHeight);
    base.customWidth = fitted.width;
    base.customHeight = fitted.height;
  }
  return base;
}

export interface GenerationDiff {
  before: Partial<GenerationSettings>;
  after: Partial<GenerationSettings>;
}

/**
 * 現在の生成設定と部分パッチの差分を算出する。
 * サイズがプリセット⇔カスタム間で変わる場合は customWidth / customHeight も比較対象に含める。
 * 差分が 1 件もなければ undefined を返す。
 */
export function diffGenerationSettings(
  current: GenerationSettings,
  patch: Partial<GenerationSettings>,
  provider: GenerationProviderId = 'novelai',
): GenerationDiff | undefined {
  const keys = new Set(Object.keys(patch) as (keyof GenerationSettings)[]);
  if (
    patch.size !== undefined &&
    patch.size !== current.size &&
    (patch.size === 'custom' || current.size === 'custom')
  ) {
    keys.add('customWidth');
    keys.add('customHeight');
  }
  const next = normalizeGeneration({ ...current, ...patch }, provider);
  const before: Partial<GenerationSettings> = {};
  const after: Partial<GenerationSettings> = {};
  const assign = <K extends keyof GenerationSettings>(
    dst: Partial<GenerationSettings>,
    k: K,
    v: GenerationSettings[K],
  ) => {
    dst[k] = v;
  };
  let changed = false;
  for (const key of keys) {
    const prevValue = current[key];
    const nextValue = next[key];
    if (Object.is(prevValue, nextValue)) continue;
    assign(before, key, prevValue);
    assign(after, key, nextValue);
    changed = true;
  }
  return changed ? { before, after } : undefined;
}

export function sizeOf(key: SizeKey | SizeInput, provider: GenerationProviderId = 'novelai'): { width: number; height: number } {
  if (typeof key === 'object') return resolveSize(key, provider);
  if (key === 'custom') return { width: SIZE_PRESETS[0]!.width, height: SIZE_PRESETS[0]!.height };
  const preset = SIZE_PRESETS.find((s) => s.key === key) ?? SIZE_PRESETS[0]!;
  return { width: preset.width, height: preset.height };
}

export function toParams(g: GenerationSettings, seed: number): GenerationParams {
  // 送信直前の安全網：正規化済みの設定は無料枠内のはずだが、未正規化の
  // カスタム寸法が渡された場合は fit せず、isFreeGeneration で確実に拒否する。
  const dims = g.size === 'custom'
    ? {
        width: g.customWidth ?? SIZE_PRESETS[0]!.width,
        height: g.customHeight ?? SIZE_PRESETS[0]!.height,
      }
    : sizeOf(g.size);
  const params = {
    ...dims,
    steps: normalizeSteps(g.steps),
    scale: normalizeScale(g.scale),
    sampler: g.sampler,
    noiseSchedule: g.noiseSchedule,
    seed,
    cfgRescale: normalizeCfgRescale(g.cfgRescale),
    dynamicThresholding: g.dynamicThresholding === true,
  };
  // 送信直前の安全網：サイズは無料枠内（64 の倍数・1024×1024 相当以下）のみ許可する。
  // ステップは API 上限（50）まで許容し、28 超は Anlas 見積もりバッジで有料表示にする。
  if (!isValidFreeSize(params.width, params.height)) throw new Error('Anlas を消費する設定になっています');
  return params;
}

import { prefixFurryDataset } from '../prompt';
import { NovelAIError } from './errors';

export const NAI_MODEL = 'nai-diffusion-5-full';
export const NAI_INPAINT_MODEL = 'nai-diffusion-5-full-inpainting';

/** Opus プランで Anlas を消費しない条件（最新の条件は公式で確認すること）。 */
export const FREE_LIMITS = {
  maxPixels: 1024 * 1024,
  maxSteps: 28,
  nSamples: 1,
  /** サイズは 64 の倍数で指定する。 */
  sizeStep: 64,
  minSide: 64,
  maxSide: 2048,
} as const;

/**
 * 公式UIの UC プリセット「heavy」の文面。ネガティブの既定値として使い、設定で編集できる。
 * NSFW を生成するときは先頭の `nsfw, ` を消して使う。
 */
export const DEFAULT_NEGATIVE =
  'nsfw, lowres, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, ' +
  'very displeasing, chromatic aberration, dithering, halftone, screentone, multiple views, logo, ' +
  'too many watermarks, negative space, blank page';

/** 公式UIがキャラクターごとに付けているネガティブ。 */
export const DEFAULT_CHARACTER_NEGATIVE = 'lowres, aliasing, ';

export interface GenerationParams {
  width: number;
  height: number;
  steps: number;
  scale: number;
  sampler: string;
  noiseSchedule: string;
  seed: number;
  /** 0〜1。0 はリスケールなし。 */
  cfgRescale: number;
  dynamicThresholding: boolean;
}

export const DEFAULT_PARAMS: Omit<GenerationParams, 'seed'> = {
  width: 832,
  height: 1216,
  steps: 28,
  scale: 5,
  sampler: 'k_euler_ancestral',
  noiseSchedule: 'karras',
  cfgRescale: 0,
  dynamicThresholding: false,
};

/** 64 の倍数・[minSide, maxSide]・maxPixels 以下を満たす寸法か。 */
export function isValidFreeSize(width: unknown, height: unknown): boolean {
  const validSide = (side: unknown): side is number =>
    typeof side === 'number' &&
    Number.isFinite(side) &&
    Number.isInteger(side) &&
    side >= FREE_LIMITS.minSide &&
    side <= FREE_LIMITS.maxSide &&
    side % FREE_LIMITS.sizeStep === 0;
  return validSide(width) && validSide(height) && width * height <= FREE_LIMITS.maxPixels;
}

export function isFreeGeneration(p: Pick<GenerationParams, 'width' | 'height' | 'steps'>): boolean {
  return (
    isValidFreeSize(p.width, p.height) &&
    Number.isFinite(p.steps) &&
    Number.isInteger(p.steps) &&
    p.steps >= 1 &&
    p.steps <= FREE_LIMITS.maxSteps
  );
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 4_294_967_295);
}

export interface CharacterInput {
  prompt: string;
  negative: string;
  /** 未指定のキャラは、誰かが座標を持つときだけ中央 (0.5, 0.5) にする。 */
  center?: { x: number; y: number };
}

export type GenerationMode = 'anime' | 'furry';

export type PreciseReferenceType = 'character' | 'style' | 'outfit';

export const PRECISE_REFERENCE_STRENGTH_MIN = 0.1;
export const PRECISE_REFERENCE_STRENGTH_MAX = 5;
export const PRECISE_REFERENCE_STRENGTH_STEP = 0.05;
export const DEFAULT_PRECISE_REFERENCE_STRENGTH = 1;

export const INPAINT_STRENGTH_MIN = 0.01;
export const INPAINT_STRENGTH_MAX = 1;
export const INPAINT_STRENGTH_STEP = 0.01;
/** #172 で実測した公式 Web UI のインペイント強度（`inpaintImg2ImgStrength`）既定値。 */
export const DEFAULT_INPAINT_STRENGTH = 1;

// #172 で実測した公式 Web UI のインペイント固定パラメータ
const INPAINT_BASE_STRENGTH = 0.7;
const INPAINT_NOISE = 0;

export interface PreciseReferenceInput {
  /** raw base64（data URL 接頭辞なし）。 */
  imageBase64: string;
  type: PreciseReferenceType;
  /** 0.1〜5.0。0 は不可とし、無効化は UI 側の enabled で行う。 */
  strength: number;
}

export interface InpaintInput {
  /** 64 の倍数・無料枠内へ正規化済みのベース画像（raw base64）。 */
  imageBase64: string;
  /** 2 値化済みのマスク画像（raw base64）。 */
  maskBase64: string;
  /** 正規化後のベース画像寸法（generation.size より優先して parameters.width/height に使う）。 */
  width: number;
  height: number;
  /** 0.01〜1.0（#172 の実測に合わせ `inpaintImg2ImgStrength` に送る）。 */
  strength: number;
  addOriginalImage: boolean;
}

export interface GenerateInput {
  prompt: string;
  negative: string;
  characters: readonly CharacterInput[];
  params: GenerationParams;
  mode?: GenerationMode;
  references?: readonly PreciseReferenceInput[];
  inpaint?: InpaintInput;
}

type Point = { x: number; y: number };

interface V4Caption {
  base_caption: string;
  char_captions: Array<{ char_caption: string; centers: Point[] }>;
}

export interface GenerateRequest {
  input: string;
  model: string;
  action: 'generate' | 'infill';
  use_new_shared_trial: boolean;
  parameters: Record<string, unknown> & {
    characterPrompts: Array<{ prompt: string; uc: string; center: Point; enabled: boolean }>;
    v4_prompt: { caption: V4Caption; use_coords: boolean; use_order: boolean };
    v4_negative_prompt: { caption: V4Caption; legacy_uc: boolean };
  };
}

// 誰も位置を持たないときは use_coords: false。そのとき公式UIは中心を (0, 0) で送っている。
// 誰かが位置を持つときは use_coords: true。指定のないキャラは中央 (0.5, 0.5)。
const NO_POSITION: Point = { x: 0, y: 0 };

function referenceBaseCaption(type: PreciseReferenceType): string {
  switch (type) {
    case 'character':
      return 'character';
    case 'style':
      return 'style';
    case 'outfit':
      return 'costume';
  }
}

function clampReferenceStrength(strength: number): number {
  if (!Number.isFinite(strength)) return DEFAULT_PRECISE_REFERENCE_STRENGTH;
  return Math.min(PRECISE_REFERENCE_STRENGTH_MAX, Math.max(PRECISE_REFERENCE_STRENGTH_MIN, strength));
}

function clampInpaintStrength(strength: number): number {
  if (!Number.isFinite(strength)) return DEFAULT_INPAINT_STRENGTH;
  const clamped = Math.min(INPAINT_STRENGTH_MAX, Math.max(INPAINT_STRENGTH_MIN, strength));
  return Math.round(clamped * 100) / 100;
}

/**
 * 公式UIは品質タグと UC プリセットの文面をクライアント側で展開してから送るので、
 * こちらも展開済みの文字列を渡す（品質タグはタグ編集画面で、ネガティブは設定で持つ）。
 * v4_prompt / v4_negative_prompt を省くと 500 になるため、常に両方入れる。
 */
export function buildGenerateRequest({
  prompt,
  negative,
  characters,
  params,
  mode = 'anime',
  references,
  inpaint,
}: GenerateInput): GenerateRequest {
  if (inpaint && references && references.length > 0) {
    throw new NovelAIError(0, 'インペイントと精密参照は同時に使用できません');
  }

  // V5 のモード切替は専用 API パラメータではなく、ベースプロンプト先頭のタグで指定する。
  const basePrompt = mode === 'furry' ? prefixFurryDataset(prompt) : prompt;
  const useCoords = characters.some((c) => c.center !== undefined);
  const pointOf = (c: CharacterInput): Point => c.center ?? (useCoords ? { x: 0.5, y: 0.5 } : NO_POSITION);
  const caption = (base: string, chars: readonly CharacterInput[], text: (c: CharacterInput) => string): V4Caption => ({
    base_caption: base,
    char_captions: chars.map((c) => ({ char_caption: text(c), centers: [pointOf(c)] })),
  });
  const referenceParams =
    !inpaint && references && references.length > 0
      ? {
          director_reference_images: references.map((r) => r.imageBase64.replace(/^data:[^,]*,/, '')),
          director_reference_descriptions: references.map((r) => ({
            caption: { base_caption: referenceBaseCaption(r.type), char_captions: [] },
            legacy_uc: false,
          })),
          director_reference_strength_values: references.map((r) => clampReferenceStrength(r.strength)),
          director_reference_secondary_strength_values: references.map(() => 0),
          director_reference_information_extracted: references.map(() => 1),
        }
      : {};

  let inpaintParams: Record<string, unknown> = {};
  if (inpaint) {
    if (!isValidFreeSize(inpaint.width, inpaint.height)) {
      throw new NovelAIError(0, 'インペイントの画像サイズが無料枠の条件を満たしていません');
    }
    const imageBase64 = inpaint.imageBase64.replace(/^data:[^,]*,/, '').trim();
    const maskBase64 = inpaint.maskBase64.replace(/^data:[^,]*,/, '').trim();
    if (!imageBase64 || !maskBase64) {
      throw new NovelAIError(0, 'インペイントの画像またはマスクが不正です');
    }
    inpaintParams = {
      strength: INPAINT_BASE_STRENGTH,
      noise: INPAINT_NOISE,
      inpaintImg2ImgStrength: clampInpaintStrength(inpaint.strength),
      extra_noise_seed: params.seed > 0 ? params.seed - 1 : 0,
      image: imageBase64,
      mask: maskBase64,
    };
  }

  return {
    input: basePrompt,
    model: inpaint ? NAI_INPAINT_MODEL : NAI_MODEL,
    action: inpaint ? 'infill' : 'generate',
    use_new_shared_trial: true,
    parameters: {
      params_version: 4,
      width: inpaint ? inpaint.width : params.width,
      height: inpaint ? inpaint.height : params.height,
      scale: params.scale,
      sampler: params.sampler,
      steps: params.steps,
      n_samples: FREE_LIMITS.nSamples,
      seed: params.seed,
      noise_schedule: params.noiseSchedule,
      autoSmea: false,
      dynamic_thresholding: params.dynamicThresholding,
      controlnet_strength: 1,
      legacy: false,
      add_original_image: inpaint ? inpaint.addOriginalImage : true,
      cfg_rescale: params.cfgRescale,
      legacy_v3_extend: false,
      use_coords: useCoords,
      legacy_uc: false,
      normalize_reference_strength_multiple: true,
      deliberate_euler_ancestral_bug: false,
      prefer_brownian: true,
      straight_alpha: true,
      // PNG なら生成情報が画像に埋め込まれ、公式UIに読み込ませて設定を再現できる
      image_format: 'png',
      characterPrompts: characters.map((c) => ({
        prompt: c.prompt,
        uc: c.negative,
        center: pointOf(c),
        enabled: true,
      })),
      v4_prompt: {
        caption: caption(basePrompt, characters, (c) => c.prompt),
        use_coords: useCoords,
        use_order: true,
      },
      v4_negative_prompt: {
        caption: caption(negative, characters, (c) => c.negative),
        legacy_uc: false,
      },
      negative_prompt: negative,
      ...referenceParams,
      ...inpaintParams,
    },
  };
}

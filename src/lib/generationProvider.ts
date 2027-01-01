import type { GeneratedCharacterDetail, GeneratedImageParams } from '../hooks/useImages';
import type { GenerationSettings } from './generation';
import type { MaskHistoryState } from './inpaint';
import type { InpaintInput } from './novelai';
import type { PreciseReferenceItem } from './referenceImage';

/** 生成バックエンドが返す 1 枚分の画像結果。 */
export interface ImageResult {
  blob: Blob;
  /** 応答にシードが含まれていればその値。 */
  seed?: number;
}

export interface GenerationProviderCharacter {
  prompt: string;
  negative: string;
  center?: { x: number; y: number };
}

export interface GenerationProviderInpaintSource {
  sourceBlob: Blob;
  maskHistory: MaskHistoryState;
  width: number;
  height: number;
  strength: number;
  addOriginalImage: boolean;
}

/** すべての生成プロバイダで共通に受け取る生成入力。 */
export interface GenerationProviderInput {
  /** プロバイダ固有の認証トークンや API キー（不要なプロバイダでは省略可）。 */
  token?: string;
  prompt: string;
  negative: string;
  characters: readonly GenerationProviderCharacter[];
  settings: GenerationSettings;
  references?: readonly PreciseReferenceItem[];
  inpaint?: InpaintInput;
  /** 変換前のインペイント入力。排他制御と AbortController の確保後に変換する。 */
  inpaintSource?: GenerationProviderInpaintSource;
}

/** 履歴へ記録する生成結果の付帯情報。 */
export interface GeneratedHistoryMetadata {
  /** 各 ImageResult.seed が未指定のときに使うシード。 */
  seed: number;
  width: number;
  height: number;
  prompt: string;
  negativePrompt: string;
  characterDetails: GeneratedCharacterDetail[];
  params: GeneratedImageParams;
}

export interface GenerationProviderOutput {
  images: ImageResult[];
  metadata: GeneratedHistoryMetadata;
}

/** useGenerator から呼び出す生成バックエンドの共通境界。 */
export interface GenerationProvider {
  readonly id: string;
  generate(input: GenerationProviderInput, signal: AbortSignal): Promise<GenerationProviderOutput>;
  describeError(error: unknown): string;
}

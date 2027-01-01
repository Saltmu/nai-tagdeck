import type { GeneratedCharacterDetail, GeneratedImageParams } from '../hooks/useImages';
import { normalizeSeed } from './generation';
import type {
  GenerationProvider,
  GenerationProviderCharacter,
  GenerationProviderInput,
  GenerationProviderOutput,
} from './generationProvider';
import type { LocalPromptModel } from './localPrompt';
import { randomSeed } from './novelai';
import {
  buildSdServerImgGenRequest,
  describeSdServerError,
  requestSdServerImages,
  type SdServerRequestOptions,
} from './sdServer';

export interface SdServerProviderConfig extends SdServerRequestOptions {
  /** ローカル生成モデル種別（既定サンプラー / CFG の選択に使用）。 */
  model?: LocalPromptModel;
  /** テスト等でランダムシード生成を差し替えるための関数。 */
  randomSeedFn?: () => number;
}

function createAbortError(signal: AbortSignal): unknown {
  if (signal.reason !== undefined) return signal.reason;
  if (typeof DOMException !== 'undefined') return new DOMException('Aborted', 'AbortError');
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

function joinPromptParts(parts: readonly string[]): string {
  return parts
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join(', ');
}

function mergePrompts(
  prompt: string,
  negative: string,
  characters: readonly GenerationProviderCharacter[],
): { prompt: string; negativePrompt: string; characterDetails: GeneratedCharacterDetail[] } {
  const activeCharacters = characters.filter((c) => c.prompt.trim().length > 0);
  const mergedPrompt = joinPromptParts([prompt, ...activeCharacters.map((c) => c.prompt)]);
  const mergedNegative = joinPromptParts([negative, ...activeCharacters.map((c) => c.negative)]);
  // sd-server はキャラクター座標指定に非対応のため center は記録しない
  const characterDetails: GeneratedCharacterDetail[] = activeCharacters.map((c) => ({
    prompt: c.prompt,
    negative: c.negative,
  }));
  return { prompt: mergedPrompt, negativePrompt: mergedNegative, characterDetails };
}

/**
 * `stable-diffusion.cpp` (`sd-server`) 向けの生成プロバイダを生成する。
 * - `input.token`（NovelAI トークン）は一切参照・送信しない。
 * - 変換済みプロンプトを受け取り、NovelAI 無料枠制限を適用せずに 1 枚生成する。
 */
export function createSdServerGenerationProvider(config: SdServerProviderConfig = {}): GenerationProvider {
  const { model = 'sdxl', randomSeedFn = randomSeed, ...requestOptions } = config;

  return {
    id: 'sd-server',

    async generate(input: GenerationProviderInput, signal: AbortSignal): Promise<GenerationProviderOutput> {
      if (signal.aborted) throw createAbortError(signal);

      const { prompt, negativePrompt, characterDetails } = mergePrompts(
        input.prompt,
        input.negative,
        input.characters,
      );
      const seed = normalizeSeed(input.settings.seed) ?? randomSeedFn();
      const body = buildSdServerImgGenRequest({
        prompt,
        negativePrompt,
        settings: input.settings,
        seed,
        model,
      });

      const images = await requestSdServerImages(body, requestOptions, signal);
      if (signal.aborted) throw createAbortError(signal);

      const params: GeneratedImageParams = {
        mode: input.settings.mode,
        steps: body.sample_params.sample_steps,
        scale: body.sample_params.guidance.txt_cfg,
        sampler: body.sample_params.sample_method,
        noiseSchedule: body.sample_params.scheduler,
        cfgRescale: 0,
        dynamicThresholding: false,
      };

      return {
        images,
        metadata: {
          seed: body.seed,
          width: body.width,
          height: body.height,
          prompt: body.prompt,
          negativePrompt: body.negative_prompt,
          characterDetails,
          params,
        },
      };
    },

    describeError(error: unknown): string {
      return describeSdServerError(error);
    },
  };
}

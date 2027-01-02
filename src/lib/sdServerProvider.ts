import type { GeneratedImageParams } from '../hooks/useImages';
import { normalizeSeed } from './generation';
import type {
  GenerationProvider,
  GenerationProviderCharacter,
  GenerationProviderInput,
  GenerationProviderOutput,
} from './generationProvider';
import { localPromptToNovelAI, type LocalPromptModel } from './localPrompt';
import { randomSeed } from './novelai';
import {
  buildSdServerImgGenRequest,
  describeSdServerError,
  mapSdServerSamplerToApp,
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
): { prompt: string; negativePrompt: string } {
  const activeCharacters = characters.filter((c) => c.prompt.trim().length > 0);
  const mergedPrompt = joinPromptParts([prompt, ...activeCharacters.map((c) => c.prompt)]);
  const mergedNegative = joinPromptParts([negative, ...activeCharacters.map((c) => c.negative)]);
  return { prompt: mergedPrompt, negativePrompt: mergedNegative };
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

      const { prompt, negativePrompt } = mergePrompts(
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
        sampler: mapSdServerSamplerToApp(body.sample_params.sample_method),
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
          prompt: localPromptToNovelAI(body.prompt),
          negativePrompt: localPromptToNovelAI(body.negative_prompt),
          // 結合済みプロンプトとの重複復元を防ぐため、単一プロンプト送信時は空配列で記録する
          characterDetails: [],
          params,
        },
      };
    },

    describeError(error: unknown): string {
      return describeSdServerError(error);
    },
  };
}

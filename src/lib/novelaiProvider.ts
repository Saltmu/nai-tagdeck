import type { GeneratedCharacterDetail, GeneratedImageParams } from '../hooks/useImages';
import { toParams } from './generation';
import type {
  GenerationProvider,
  GenerationProviderInput,
  GenerationProviderOutput,
} from './generationProvider';
import {
  createInpaintMaskBase64,
  InpaintImageError,
  prepareInpaintBaseImageBase64,
} from './inpaint';
import {
  buildGenerateRequest,
  describeError as describeNovelAIError,
  randomSeed,
  requestImages,
  type GenerateRequest,
  type InpaintInput,
  type PreciseReferenceInput,
} from './novelai';
import { promptSelectsFurry } from './prompt';
import { prepareReferenceImageBase64, ReferenceImageError } from './referenceImage';

function createAbortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('Aborted', 'AbortError');
}

function recordedCharacters(body: GenerateRequest): GeneratedCharacterDetail[] {
  const useCoords = body.parameters.use_coords === true;
  return body.parameters.characterPrompts.map((c) => ({
    prompt: c.prompt,
    negative: c.uc,
    ...(useCoords ? { center: { x: c.center.x, y: c.center.y } } : {}),
  }));
}

function recordedParams(input: string, params: ReturnType<typeof toParams>): GeneratedImageParams {
  return {
    mode: promptSelectsFurry(input) ? 'furry' : 'anime',
    steps: params.steps,
    scale: params.scale,
    sampler: params.sampler,
    noiseSchedule: params.noiseSchedule,
    cfgRescale: params.cfgRescale,
    dynamicThresholding: params.dynamicThresholding,
  };
}

/** NovelAI Diffusion V5 API 向けの生成プロバイダ実装。 */
export const novelaiGenerationProvider: GenerationProvider = {
  id: 'novelai',

  async generate(input: GenerationProviderInput, signal: AbortSignal): Promise<GenerationProviderOutput> {
    const { token = '', prompt, negative, characters, settings, references, inpaint, inpaintSource } = input;
    const seed = settings.seed ?? randomSeed();
    const params = toParams(settings, seed);

    let preparedInpaint: InpaintInput | undefined = inpaint;
    if (inpaintSource) {
      let imageBase64: string;
      let maskBase64: string;
      try {
        imageBase64 = await prepareInpaintBaseImageBase64(
          inpaintSource.sourceBlob,
          inpaintSource.width,
          inpaintSource.height,
        );
        if (signal.aborted) throw createAbortError(signal);
        maskBase64 = createInpaintMaskBase64(
          inpaintSource.maskHistory,
          inpaintSource.width,
          inpaintSource.height,
        );
      } catch (e) {
        if (signal.aborted) throw createAbortError(signal);
        throw e instanceof InpaintImageError
          ? e
          : new InpaintImageError('インペイント用の画像を準備できませんでした');
      }
      if (signal.aborted) throw createAbortError(signal);
      preparedInpaint = {
        imageBase64,
        maskBase64,
        width: inpaintSource.width,
        height: inpaintSource.height,
        strength: inpaintSource.strength,
        addOriginalImage: inpaintSource.addOriginalImage,
      };
    }

    const preparedReferences: PreciseReferenceInput[] = [];
    // インペイント時は精密参照と排他（リクエストに含めない）
    if (!preparedInpaint && references && references.length > 0) {
      for (const ref of references) {
        if (!ref.enabled) continue;
        const imageBase64 = await prepareReferenceImageBase64(ref.blob);
        if (signal.aborted) throw createAbortError(signal);
        preparedReferences.push({
          imageBase64,
          type: ref.type,
          strength: ref.strength,
        });
      }
    }
    if (signal.aborted) throw createAbortError(signal);

    const body = buildGenerateRequest({
      prompt,
      negative,
      characters: [...characters],
      params,
      mode: settings.mode,
      references: !preparedInpaint && preparedReferences.length > 0 ? preparedReferences : undefined,
      inpaint: preparedInpaint,
    });
    if (signal.aborted) throw createAbortError(signal);

    const images = await requestImages(token, body, signal);
    if (signal.aborted) throw createAbortError(signal);

    const negativePrompt =
      typeof body.parameters.negative_prompt === 'string' ? body.parameters.negative_prompt : negative;
    const characterDetails = recordedCharacters(body);
    const imageParams = recordedParams(body.input, params);
    const width = preparedInpaint ? preparedInpaint.width : params.width;
    const height = preparedInpaint ? preparedInpaint.height : params.height;

    return {
      images,
      metadata: {
        seed,
        width,
        height,
        prompt: body.input,
        negativePrompt,
        characterDetails,
        params: imageParams,
      },
    };
  },

  describeError(error: unknown): string {
    return error instanceof ReferenceImageError || error instanceof InpaintImageError
      ? error.message
      : describeNovelAIError(error);
  },
};

import type { InpaintSession } from '../hooks/useInpaintSession';
import type { Settings } from '../types';
import type { GenerationSettings } from './generation';
import type { GenerationProviderInput } from './generationProvider';
import type { LocalPromptResult } from './localPrompt';
import type { CharacterPrompt } from './prompt';
import type { PreciseReferenceItem } from './referenceImage';
import { normalizeSdServerBaseUrl } from './sdServer';

export interface PrepareGenerationInput {
  token: string | null;
  basePrompt: string;
  characterPrompts: readonly CharacterPrompt[];
  negativePrompt: string;
  localPrompt?: LocalPromptResult;
  settings: Pick<Settings, 'generationProvider' | 'sdServerUrl' | 'characterNegativePrompt'>;
  generation: GenerationSettings;
  activeReferences?: readonly PreciseReferenceItem[];
  activeInpaint?: InpaintSession | null;
}

export type PrepareGenerationResult =
  | {
      ok: true;
      input: GenerationProviderInput;
    }
  | {
      ok: false;
      blocker: string;
      message: string;
      durationMs: number;
      openSettings: boolean;
    };

function validateSdServerUrl(rawUrl: string): string | null {
  try {
    normalizeSdServerBaseUrl(rawUrl);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : 'sd-server の接続先 URL を確認してください';
  }
}

function prepareSdServerGeneration(args: PrepareGenerationInput): PrepareGenerationResult {
  const sdServerUrlError = validateSdServerUrl(args.settings.sdServerUrl);
  if (sdServerUrlError) {
    return {
      ok: false,
      blocker: sdServerUrlError,
      message: `${sdServerUrlError}。設定タブで確認してください`,
      durationMs: 3500,
      openSettings: true,
    };
  }
  const prompt = args.localPrompt?.prompt ?? args.basePrompt;
  if (!prompt) {
    return {
      ok: false,
      blocker: 'ON のタグがありません',
      message: 'ON のタグがありません',
      durationMs: 3000,
      openSettings: false,
    };
  }
  // ローカル生成では NovelAI トークン・精密参照・インペイント・キャラ座標を送らない
  return {
    ok: true,
    input: {
      prompt,
      negative: args.localPrompt?.negativePrompt ?? args.negativePrompt,
      characters: [],
      settings: args.generation,
    },
  };
}

function prepareNovelAIGeneration(args: PrepareGenerationInput): PrepareGenerationResult {
  if (!args.token) {
    return {
      ok: false,
      blocker: 'トークンが未設定です',
      message: 'トークンが未設定です。設定タブで入力してください',
      durationMs: 3500,
      openSettings: true,
    };
  }
  const missingPrompt =
    !args.basePrompt && !(args.generation.mode === 'furry' && args.characterPrompts.length > 0);
  if (missingPrompt) {
    return {
      ok: false,
      blocker: 'ベースに ON のタグがありません',
      message: 'ベースに ON のタグがありません',
      durationMs: 3000,
      openSettings: false,
    };
  }
  const characters = args.characterPrompts.map((c) => ({
    prompt: c.prompt,
    negative: c.negative !== undefined ? c.negative : args.settings.characterNegativePrompt,
    ...(c.center ? { center: c.center } : {}),
  }));

  if (args.activeInpaint) {
    return {
      ok: true,
      input: {
        token: args.token,
        prompt: args.basePrompt,
        negative: args.negativePrompt,
        characters,
        settings: args.generation,
        inpaintSource: {
          sourceBlob: args.activeInpaint.sourceBlob,
          maskHistory: args.activeInpaint.maskHistory,
          width: args.activeInpaint.width,
          height: args.activeInpaint.height,
          strength: args.activeInpaint.strength,
          addOriginalImage: args.activeInpaint.addOriginalImage,
        },
      },
    };
  }

  return {
    ok: true,
    input: {
      token: args.token,
      prompt: args.basePrompt,
      negative: args.negativePrompt,
      characters,
      settings: args.generation,
      references: args.activeReferences,
    },
  };
}

export function prepareGeneration(args: PrepareGenerationInput): PrepareGenerationResult {
  return args.settings.generationProvider === 'sd-server'
    ? prepareSdServerGeneration(args)
    : prepareNovelAIGeneration(args);
}

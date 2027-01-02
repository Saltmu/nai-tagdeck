import type { GenerationProviderId, LocalPromptModel, NsfwModelId, Settings } from '../types';
import { DEFAULT_CHARACTER_NEGATIVE } from './novelai';
import { DEFAULT_SD_SERVER_URL } from './sdServerConstants';

export const NSFW_MODEL_IDS: readonly NsfwModelId[] = ['MobileNetV2', 'MobileNetV2Mid', 'InceptionV3'];

export const GENERATION_PROVIDER_IDS: readonly GenerationProviderId[] = ['novelai', 'sd-server'];

export const LOCAL_PROMPT_MODELS: readonly LocalPromptModel[] = ['sdxl', 'anima'];

export function isNsfwModelId(value: unknown): value is NsfwModelId {
  return value === 'MobileNetV2' || value === 'MobileNetV2Mid' || value === 'InceptionV3';
}

export function isGenerationProviderId(value: unknown): value is GenerationProviderId {
  return value === 'novelai' || value === 'sd-server';
}

export function isLocalPromptModel(value: unknown): value is LocalPromptModel {
  return value === 'sdxl' || value === 'anima';
}

export const DEFAULT_SETTINGS: Settings = {
  weightSyntax: 'numeric',
  characterNegativePrompt: DEFAULT_CHARACTER_NEGATIVE,
  theme: 'system',
  nsfwCheckEnabled: true,
  nsfwModel: 'MobileNetV2',
  generationProvider: 'novelai',
  sdServerUrl: DEFAULT_SD_SERVER_URL,
  localModel: 'sdxl',
};

export function isDefaultSettings(s: Settings): boolean {
  return (
    s.weightSyntax === DEFAULT_SETTINGS.weightSyntax &&
    s.characterNegativePrompt === DEFAULT_SETTINGS.characterNegativePrompt &&
    s.theme === DEFAULT_SETTINGS.theme &&
    s.nsfwCheckEnabled === DEFAULT_SETTINGS.nsfwCheckEnabled &&
    s.nsfwModel === DEFAULT_SETTINGS.nsfwModel &&
    s.generationProvider === DEFAULT_SETTINGS.generationProvider &&
    s.sdServerUrl === DEFAULT_SETTINGS.sdServerUrl &&
    s.localModel === DEFAULT_SETTINGS.localModel
  );
}

/** 以前は設定に文字列で持っていたネガティブ。移行用に取り出す（なければ null）。 */
export function legacyNegativePrompt(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = (raw as Record<string, unknown>).negativePrompt;
  return typeof value === 'string' ? value : null;
}

/** 保存データを読み込むとき、欠けている項目は既定値で補う（空文字は「ネガティブなし」として残す）。 */
export function normalizeSettings(raw: unknown): Settings {
  const r = raw && typeof raw === 'object' ? (raw as Partial<Record<keyof Settings, unknown>>) : {};
  const text = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);
  return {
    weightSyntax: r.weightSyntax === 'brace' ? 'brace' : 'numeric',
    characterNegativePrompt: text(r.characterNegativePrompt, DEFAULT_SETTINGS.characterNegativePrompt),
    // theme を持たない旧データ・旧バックアップは 'system' へフォールバックする。
    theme: r.theme === 'light' || r.theme === 'dark' ? r.theme : 'system',
    // NSFW 設定を持たない旧データ・旧バックアップは既定値へフォールバックする。
    nsfwCheckEnabled: typeof r.nsfwCheckEnabled === 'boolean' ? r.nsfwCheckEnabled : DEFAULT_SETTINGS.nsfwCheckEnabled,
    nsfwModel: isNsfwModelId(r.nsfwModel) ? r.nsfwModel : DEFAULT_SETTINGS.nsfwModel,
    // 生成先・ローカル設定を持たない旧データ・旧バックアップは NovelAI 既定値へフォールバックする。
    generationProvider: isGenerationProviderId(r.generationProvider)
      ? r.generationProvider
      : DEFAULT_SETTINGS.generationProvider,
    sdServerUrl: text(r.sdServerUrl, DEFAULT_SETTINGS.sdServerUrl),
    localModel: isLocalPromptModel(r.localModel) ? r.localModel : DEFAULT_SETTINGS.localModel,
  };
}

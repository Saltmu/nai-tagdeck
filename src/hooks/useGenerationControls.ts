import { useCallback, useEffect } from 'react';
import type { Settings } from '../types';
import type { Generator } from './useGenerator';
import type { InpaintSession } from './useInpaintSession';
import type { GenerationSettings } from '../lib/generation';
import type { LocalPromptResult } from '../lib/localPrompt';
import type { buildCharacterPrompts } from '../lib/prompt';
import type { PreciseReferenceItem } from '../lib/referenceImage';
import { normalizeSdServerBaseUrl } from '../lib/sdServer';

interface Args {
  generator: Generator;
  token: string | null;
  basePrompt: string;
  characterPrompts: ReturnType<typeof buildCharacterPrompts>;
  /** ネガティブのタグから組み立てた文面。 */
  negativePrompt: string;
  /** ローカル生成（sd-server）向けの変換済みプロンプト。 */
  localPrompt?: LocalPromptResult;
  settings: Settings;
  generation: GenerationSettings;
  activeReferences?: readonly PreciseReferenceItem[];
  activeInpaint?: InpaintSession | null;
  show: (message: string, duration?: number) => void;
  onOpenSettings: () => void;
  /** 競合解決中やチュートリアル中など、グローバルショートカットと生成開始を止める間は true。 */
  shortcutsDisabled?: boolean;
}

function validateSdServerUrl(rawUrl: string): string | null {
  try {
    normalizeSdServerBaseUrl(rawUrl);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : 'sd-server の接続先 URL を確認してください';
  }
}

export function useGenerationControls({
  generator,
  token,
  basePrompt,
  characterPrompts,
  negativePrompt,
  localPrompt,
  settings,
  generation,
  activeReferences,
  activeInpaint,
  show,
  onOpenSettings,
  shortcutsDisabled = false,
}: Args) {
  const { generating, generate, error } = generator;
  const isLocal = settings.generationProvider === 'sd-server';
  const sdServerUrlError = isLocal ? validateSdServerUrl(settings.sdServerUrl) : null;
  // ---- 生成（ヘッダー・生成パネル・Ctrl+Enter の共通処理） ----
  // ケモノモードは先頭に fur dataset を補えるため、キャラに ON のタグがあればベースが空でも生成できる。
  // ローカル生成はキャラも含めた単一プロンプトへ変換するため、変換後プロンプトの有無で判定する。
  const missingPrompt = isLocal
    ? !(localPrompt?.prompt ?? basePrompt)
    : !basePrompt && !(generation.mode === 'furry' && characterPrompts.length > 0);
  const blocker = isLocal
    ? sdServerUrlError
      ? sdServerUrlError
      : missingPrompt
        ? 'ON のタグがありません'
        : null
    : !token
      ? 'トークンが未設定です'
      : missingPrompt
        ? 'ベースに ON のタグがありません'
        : null;

  const startGenerate = useCallback(() => {
    if (generating || shortcutsDisabled) return;
    if (isLocal) {
      if (sdServerUrlError) {
        show(`${sdServerUrlError}。設定タブで確認してください`, 3500);
        onOpenSettings();
        return;
      }
      if (missingPrompt) {
        show('ON のタグがありません', 3000);
        return;
      }
      // ローカル生成では NovelAI トークン・精密参照・インペイント・キャラ座標を送らない
      void generate({
        prompt: localPrompt?.prompt ?? basePrompt,
        negative: localPrompt?.negativePrompt ?? negativePrompt,
        characters: [],
        settings: generation,
      });
      return;
    }

    if (!token) {
      show('トークンが未設定です。設定タブで入力してください', 3500);
      onOpenSettings();
      return;
    }
    if (missingPrompt) {
      show('ベースに ON のタグがありません', 3000);
      return;
    }
    const characters = characterPrompts.map((c) => ({
      prompt: c.prompt,
      negative: c.negative !== undefined ? c.negative : settings.characterNegativePrompt,
      ...(c.center ? { center: c.center } : {}),
    }));

    if (activeInpaint) {
      void generate({
        token,
        prompt: basePrompt,
        negative: negativePrompt,
        characters,
        settings: generation,
        inpaintSource: {
          sourceBlob: activeInpaint.sourceBlob,
          maskHistory: activeInpaint.maskHistory,
          width: activeInpaint.width,
          height: activeInpaint.height,
          strength: activeInpaint.strength,
          addOriginalImage: activeInpaint.addOriginalImage,
        },
      });
      return;
    }

    void generate({
      token,
      prompt: basePrompt,
      negative: negativePrompt,
      characters,
      settings: generation,
      references: activeReferences,
    });
  }, [
    generating,
    shortcutsDisabled,
    isLocal,
    sdServerUrlError,
    generate,
    token,
    basePrompt,
    localPrompt,
    missingPrompt,
    characterPrompts,
    negativePrompt,
    settings,
    generation,
    activeReferences,
    activeInpaint,
    show,
    onOpenSettings,
  ]);

  // Ctrl+Enter（Mac は ⌘+Enter）でどこからでも生成する
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (shortcutsDisabled) return;
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) {
        e.preventDefault();
        startGenerate();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsDisabled, startGenerate]);

  // 生成パネルが見えていないとき（狭い画面の編集タブ）でも失敗に気づけるようにする
  useEffect(() => {
    if (error) show(error, 6000);
  }, [error, show]);

  return { blocker, startGenerate };
}

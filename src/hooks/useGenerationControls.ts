import { useCallback, useEffect, useMemo } from 'react';
import type { Settings } from '../types';
import type { Generator } from './useGenerator';
import type { InpaintSession } from './useInpaintSession';
import type { GenerationSettings } from '../lib/generation';
import type { LocalPromptResult } from '../lib/localPrompt';
import { prepareGeneration } from '../lib/prepareGeneration';
import type { buildCharacterPrompts } from '../lib/prompt';
import type { PreciseReferenceItem } from '../lib/referenceImage';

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
  const prepared = useMemo(
    () =>
      prepareGeneration({
        token,
        basePrompt,
        characterPrompts,
        negativePrompt,
        localPrompt,
        settings,
        generation,
        activeReferences,
        activeInpaint,
      }),
    [
      token,
      basePrompt,
      characterPrompts,
      negativePrompt,
      localPrompt,
      settings,
      generation,
      activeReferences,
      activeInpaint,
    ],
  );
  const blocker = prepared.ok ? null : prepared.blocker;

  const startGenerate = useCallback(() => {
    if (generating || shortcutsDisabled) return;
    if (!prepared.ok) {
      show(prepared.message, prepared.durationMs);
      if (prepared.openSettings) onOpenSettings();
      return;
    }
    void generate(prepared.input);
  }, [generating, shortcutsDisabled, prepared, generate, show, onOpenSettings]);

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

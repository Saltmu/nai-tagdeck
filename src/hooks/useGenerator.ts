import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  GenerationProvider,
  GenerationProviderInpaintSource,
  GenerationProviderInput,
} from '../lib/generationProvider';
import { novelaiGenerationProvider } from '../lib/novelaiProvider';
import type { NewImage } from './useImages';

export type InpaintGenerateSource = GenerationProviderInpaintSource;

export type GenerateArgs = GenerationProviderInput;

export interface Generator {
  generating: boolean;
  error: string | null;
  /** ボタンを押したときだけ呼ぶ（規約上、生成は人の操作で始める）。 */
  generate: (args: GenerateArgs) => Promise<void>;
  cancel: () => void;
  dismissError: () => void;
}

export function useGenerator(
  onImages: (images: NewImage[]) => void,
  /** 画像の受け取りに成功したときだけ呼ぶ（生成完了後の処理用）。 */
  onSuccess?: () => void,
  /** 生成処理を担うプロバイダ（既定は NovelAI）。 */
  provider: GenerationProvider = novelaiGenerationProvider,
): Generator {
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;
  const providerRef = useRef(provider);
  providerRef.current = provider;
  useEffect(() => () => controller.current?.abort(), []);

  const generate = useCallback(
    async (args: GenerateArgs) => {
      if (controller.current) return; // 同時に1件まで
      const ctrl = new AbortController();
      const activeProvider = providerRef.current;
      controller.current = ctrl;
      setGenerating(true);
      setError(null);
      try {
        const { images, metadata } = await activeProvider.generate(args, ctrl.signal);
        if (ctrl.signal.aborted) return;
        onImages(
          images.map((r) => ({
            blob: r.blob,
            seed: r.seed ?? metadata.seed,
            width: metadata.width,
            height: metadata.height,
            prompt: metadata.prompt,
            characterPrompts: metadata.characterDetails.map((c) => c.prompt),
            negativePrompt: metadata.negativePrompt,
            characterDetails: metadata.characterDetails,
            params: metadata.params,
            createdAt: Date.now(),
          })),
        );
        onSuccessRef.current?.();
      } catch (e) {
        if (!ctrl.signal.aborted) {
          setError(activeProvider.describeError(e));
        }
      } finally {
        if (controller.current === ctrl) {
          controller.current = null;
          setGenerating(false);
        }
      }
    },
    [onImages],
  );

  const cancel = useCallback(() => controller.current?.abort(), []);
  const dismissError = useCallback(() => setError(null), []);

  return { generating, error, generate, cancel, dismissError };
}

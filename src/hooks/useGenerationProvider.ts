import { useMemo } from 'react';
import { getGenerationCapabilities, type GenerationCapabilities } from '../lib/generationCapabilities';
import type { GenerationProvider } from '../lib/generationProvider';
import { novelaiGenerationProvider } from '../lib/novelaiProvider';
import { createSdServerGenerationProvider } from '../lib/sdServerProvider';
import type { Settings } from '../types';

export interface GenerationProviderSelection {
  activeProvider: GenerationProvider;
  capabilities: GenerationCapabilities;
}

type ProviderSettings = Pick<Settings, 'generationProvider' | 'sdServerUrl' | 'localModel'>;

export function useGenerationProvider(settings: ProviderSettings): GenerationProviderSelection {
  const { generationProvider, sdServerUrl, localModel } = settings;
  const activeProvider = useMemo<GenerationProvider>(
    () =>
      generationProvider === 'sd-server'
        ? createSdServerGenerationProvider({
            baseUrl: sdServerUrl,
            model: localModel,
          })
        : novelaiGenerationProvider,
    [generationProvider, sdServerUrl, localModel],
  );
  const capabilities = getGenerationCapabilities(generationProvider);
  return useMemo(
    () => ({ activeProvider, capabilities }),
    [activeProvider, capabilities],
  );
}

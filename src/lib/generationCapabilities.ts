import type { GenerationProviderId } from '../types';

export interface GenerationCapabilities {
  readonly requiresToken: boolean;
  readonly supportsAnlas: boolean;
  readonly supportsPreciseReference: boolean;
  readonly supportsInpaint: boolean;
  readonly supportsCharacterPosition: boolean;
}

const GENERATION_CAPABILITIES: Record<GenerationProviderId, GenerationCapabilities> = {
  novelai: {
    requiresToken: true,
    supportsAnlas: true,
    supportsPreciseReference: true,
    supportsInpaint: true,
    supportsCharacterPosition: true,
  },
  'sd-server': {
    requiresToken: false,
    supportsAnlas: false,
    supportsPreciseReference: false,
    supportsInpaint: false,
    supportsCharacterPosition: false,
  },
};

export function getGenerationCapabilities(id: GenerationProviderId): GenerationCapabilities {
  return GENERATION_CAPABILITIES[id];
}

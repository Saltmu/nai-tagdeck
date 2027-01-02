import { resolveSize } from '../lib/generation';
import { getGenerationCapabilities } from '../lib/generationCapabilities';
import type { NsfwModelId } from '../types';
import type {
  DerivedPrompts,
  LiveWorkbenchInput,
  WorkbenchReferenceControls,
  WorkbenchSession,
} from './useWorkbenchSession';

export const LOCAL_UNAVAILABLE_REFERENCE_CONTROLS: WorkbenchReferenceControls = {
  available: false,
  reason: 'local',
};

export interface BuildLiveWorkbenchSessionArgs {
  live: LiveWorkbenchInput;
  prompts: DerivedPrompts;
  notify: (message: string) => void;
  onCopy: (text: string, label: string) => void;
  nsfwCheckEnabled: boolean;
  nsfwModel: NsfwModelId;
}

export function buildLiveWorkbenchSession({
  live,
  prompts,
  notify,
  onCopy,
  nsfwCheckEnabled,
  nsfwModel,
}: BuildLiveWorkbenchSessionArgs): WorkbenchSession {
  const capabilities = getGenerationCapabilities(live.provider);
  const activeRefs = capabilities.supportsPreciseReference ? live.referenceImage.activeItems : [];
  const activeInpaint = capabilities.supportsInpaint ? live.inpaint.activeSession : null;
  const canvasSize = resolveSize(live.generation, live.provider);
  const pendingSize = activeInpaint
    ? { width: activeInpaint.width, height: activeInpaint.height }
    : canvasSize;

  return {
    mode: 'live',
    splitterDisabled: false,
    editor: {
      workspace: live.workspace,
      dispatch: live.dispatch,
      onApplyPresetLoad: live.onApplyPresetLoad,
      loaded: live.loaded,
      dictionary: live.dictionary,
      syntax: live.syntax,
      onCopy,
      notify,
      presets: live.presets,
      onPickPng: live.onPickPng,
      onReadPng: live.onReadPng,
      characterNegative: live.characterNegative,
      onCharacterNegativeChange: live.onCharacterNegativeChange,
      generation: live.generation,
      provider: live.provider,
      settingsReady: live.settingsReady,
      workspaceReady: live.loaded,
      canvasSize,
    },
    images: {
      images: live.imageStore.images,
      generating: live.generator.generating,
      pendingSize,
      evictedCount: live.imageStore.evictedCount,
      onDismissEviction: live.imageStore.dismissEviction,
      onRemove: live.imageStore.remove,
      onClear: live.imageStore.clear,
      onUseSeed: live.onUseSeed,
      onDownloaded: live.imageStore.markDownloaded,
      onTogglePin: live.imageStore.togglePinned,
      onPickPng: live.onPickPng,
      onReadPng: live.onReadPng,
      onUseAsReference: capabilities.supportsPreciseReference ? live.onUseAsReference : undefined,
      onInpaint: capabilities.supportsInpaint ? live.onStartInpaintFromImage : undefined,
      onOpenDisclaimer: live.onOpenDisclaimer,
      nsfwCheckEnabled,
      nsfwModel,
    },
    prompts: {
      basePrompt: prompts.basePrompt,
      characterPrompts: prompts.characterPrompts,
      negativePrompt: prompts.negativePrompt,
      syntax: live.syntax,
      onSyntaxChange: live.onSyntaxChange,
      onCopy,
      mode: live.generation.mode,
      characterNegative: live.characterNegative,
      provider: live.provider,
      localModel: live.localModel,
      localPrompt: live.localPrompt,
    },
    generation: {
      generation: live.generation,
      onGenerationChange: live.onGenerationChange,
      onClearSeed: live.onClearSeed,
      generator: live.generator,
      token: live.token,
      blocker: live.blocker,
      onGenerate: live.onGenerate,
      anlas: capabilities.supportsAnlas ? live.anlas : undefined,
      provider: live.provider,
      localModel: live.localModel,
      sdServerUrl: live.sdServerUrl,
      onOpenSettings: live.onOpenSettings,
      referenceCount: activeRefs.length,
      activeReferences: activeRefs,
      onDisableReference: capabilities.supportsPreciseReference ? live.referenceImage.disableAll : undefined,
      onOpenReferenceTab: capabilities.supportsPreciseReference ? live.onOpenReferenceTab : undefined,
      inpaintSession: activeInpaint,
      onResumeInpaint: capabilities.supportsInpaint ? live.onResumeInpaint : undefined,
      onDisableInpaint: capabilities.supportsInpaint ? live.onDisableInpaint : undefined,
    },
    dock: {
      referenceActive: activeRefs.length > 0,
      referenceCount: activeRefs.length,
      history: live.history,
      error: live.generator.error,
      onDismissError: live.generator.dismissError,
      referenceControls:
        !capabilities.supportsPreciseReference && !capabilities.supportsInpaint
          ? LOCAL_UNAVAILABLE_REFERENCE_CONTROLS
          : {
              available: true,
              reference: live.referenceImage,
              inpaint: live.inpaint,
              onStartInpaintFile: live.onStartInpaintFromFile,
              onResumeInpaint: live.onResumeInpaint,
              onToggleInpaintEnabled: live.onToggleInpaintEnabled,
              onDiscardInpaint: live.onDiscardInpaint,
            },
    },
  };
}

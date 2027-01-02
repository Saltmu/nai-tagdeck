import type { ComponentProps } from 'react';
import type { HistoryControls } from '../components/HistoryControls';
import { resolveSize } from '../lib/generation';
import type { NsfwModelId } from '../types';
import type { Generator } from './useGenerator';
import type {
  DerivedPrompts,
  TutorialSandbox,
  WorkbenchReferenceControls,
  WorkbenchSession,
} from './useWorkbenchSession';

const noop = () => {};

const TUTORIAL_DISABLED_HISTORY: ComponentProps<typeof HistoryControls> = {
  canUndo: false,
  canRedo: false,
  undo: noop,
  redo: noop,
  status: '',
};

const TUTORIAL_UNAVAILABLE_REFERENCE_CONTROLS: WorkbenchReferenceControls = {
  available: false,
  reason: 'tutorial',
};

export interface BuildTutorialWorkbenchSessionArgs {
  sandbox: TutorialSandbox;
  onOpenSettings: () => void;
  tutorialGenerator: Generator;
  prompts: DerivedPrompts;
  notify: (message: string) => void;
  onCopy: (text: string, label: string) => void;
  nsfwCheckEnabled: boolean;
  nsfwModel: NsfwModelId;
}

export function buildTutorialWorkbenchSession({
  sandbox,
  onOpenSettings,
  tutorialGenerator,
  prompts,
  notify,
  onCopy,
  nsfwCheckEnabled,
  nsfwModel,
}: BuildTutorialWorkbenchSessionArgs): WorkbenchSession {
  const canvasSize = resolveSize(sandbox.generation);

  return {
    mode: 'tutorial',
    splitterDisabled: true,
    editor: {
      workspace: sandbox.workspace,
      dispatch: sandbox.dispatch,
      onApplyPresetLoad: undefined,
      loaded: true,
      dictionary: sandbox.dictionary,
      syntax: sandbox.syntax,
      onCopy,
      notify,
      presets: sandbox.presets,
      onPickPng: undefined,
      onReadPng: undefined,
      characterNegative: sandbox.characterNegative,
      onCharacterNegativeChange: sandbox.setCharacterNegative,
      generation: sandbox.generation,
      provider: 'novelai',
      settingsReady: true,
      workspaceReady: true,
      canvasSize,
    },
    images: {
      images: sandbox.images,
      generating: sandbox.generating,
      pendingSize: canvasSize,
      evictedCount: 0,
      onDismissEviction: noop,
      onRemove: sandbox.removeImage,
      onClear: sandbox.clearImages,
      onUseSeed: sandbox.applySeed,
      onDownloaded: sandbox.markDownloaded,
      onTogglePin: sandbox.togglePinned,
      onPickPng: undefined,
      onReadPng: undefined,
      onUseAsReference: undefined,
      onInpaint: undefined,
      onOpenDisclaimer: undefined,
      nsfwCheckEnabled,
      nsfwModel,
    },
    prompts: {
      basePrompt: prompts.basePrompt,
      characterPrompts: prompts.characterPrompts,
      negativePrompt: prompts.negativePrompt,
      syntax: sandbox.syntax,
      onSyntaxChange: sandbox.setSyntax,
      onCopy,
      mode: sandbox.generation.mode,
      characterNegative: sandbox.characterNegative,
      provider: 'novelai',
      localModel: 'sdxl',
    },
    generation: {
      generation: sandbox.generation,
      onGenerationChange: sandbox.updateGeneration,
      onClearSeed: sandbox.clearSeed,
      generator: tutorialGenerator,
      token: sandbox.token,
      blocker: null,
      onGenerate: sandbox.simulateGenerate,
      anlas: undefined,
      provider: 'novelai',
      localModel: 'sdxl',
      sdServerUrl: '',
      onOpenSettings,
      referenceCount: 0,
      activeReferences: [],
      onDisableReference: undefined,
      onOpenReferenceTab: undefined,
      inpaintSession: null,
      onResumeInpaint: undefined,
      onDisableInpaint: undefined,
    },
    dock: {
      referenceActive: false,
      referenceCount: 0,
      history: TUTORIAL_DISABLED_HISTORY,
      error: null,
      onDismissError: noop,
      referenceControls: TUTORIAL_UNAVAILABLE_REFERENCE_CONTROLS,
    },
  };
}

import { type ComponentProps, useMemo } from 'react';
import type { HistoryControls } from '../components/HistoryControls';
import type { PromptSource } from '../components/PromptImportDialog';
import { resolveSize, type GenerationSettings } from '../lib/generation';
import { getGenerationCapabilities } from '../lib/generationCapabilities';
import type { LocalPromptResult } from '../lib/localPrompt';
import {
  buildCategoryPrompt,
  buildCharacterPrompts,
  buildPrompt,
  type CharacterPrompt,
} from '../lib/prompt';
import type { EditorSnapshot } from '../lib/editorCommands';
import type { Preset } from '../lib/presets';
import type { PreciseReferenceItem } from '../lib/referenceImage';
import type { WorkspaceAction } from '../lib/workspace';
import type { GenerationProviderId, LocalPromptModel, NsfwModelId, WeightSyntax, Workspace } from '../types';
import type { AnlasState } from './useAnlas';
import type { Dictionary } from './useDictionary';
import type { Generator } from './useGenerator';
import type { GeneratedImage, ImageStore } from './useImages';
import type { InpaintSession, InpaintSessionStore } from './useInpaintSession';
import type { PresetStore } from './usePresets';
import type { ReferenceImageStore } from './useReferenceImage';
import type { UndoExtras } from './useTagUndo';
import type { TokenState } from './useToken';
import type { useTutorialOverlay } from './useTutorialOverlay';

export type WorkbenchMode = 'live' | 'tutorial';

export type TutorialSandbox = ReturnType<typeof useTutorialOverlay>['sandbox'];

export interface DerivedPrompts {
  basePrompt: string;
  characterPrompts: CharacterPrompt[];
  negativePrompt: string;
}

/** 選択済みのワークスペースと構文から表示・生成に使うプロンプトを一括算出する。 */
export function useDerivedPrompts(workspace: Workspace, syntax: WeightSyntax): DerivedPrompts {
  const basePrompt = useMemo(
    () => buildPrompt(workspace.base, syntax),
    [workspace.base, syntax],
  );
  const characterPrompts = useMemo(
    () => buildCharacterPrompts(workspace.characters, syntax),
    [workspace.characters, syntax],
  );
  const negativePrompt = useMemo(
    () => buildCategoryPrompt(workspace.negative, syntax),
    [workspace.negative, syntax],
  );
  return useMemo(
    () => ({ basePrompt, characterPrompts, negativePrompt }),
    [basePrompt, characterPrompts, negativePrompt],
  );
}

/** 利用不可の操作も必須プロパティとして `undefined` を要求し、未指定時の本番フォールバックを防ぐ。 */
export interface WorkbenchEditorSession {
  workspace: Workspace;
  dispatch: (action: WorkspaceAction, extras?: UndoExtras) => void;
  onApplyPresetLoad: ((preset: Preset, current: EditorSnapshot) => void) | undefined;
  loaded: boolean;
  dictionary: Dictionary;
  syntax: WeightSyntax;
  onCopy: (text: string, label: string) => void;
  notify: (message: string) => void;
  presets: PresetStore;
  onPickPng: (() => void) | undefined;
  onReadPng: ((source: PromptSource) => void) | undefined;
  characterNegative: string;
  onCharacterNegativeChange: (value: string) => void;
  generation: GenerationSettings;
  provider: GenerationProviderId;
  settingsReady: boolean;
  workspaceReady: boolean;
  canvasSize: { width: number; height: number };
}

export interface WorkbenchImagesSession {
  images: GeneratedImage[];
  generating: boolean;
  pendingSize: { width: number; height: number };
  evictedCount: number;
  onDismissEviction: () => void;
  onRemove: (id: string) => void;
  onClear: () => void;
  onUseSeed: (seed: number) => void;
  onDownloaded: (id: string) => void;
  onTogglePin: (id: string) => void;
  onPickPng: (() => void) | undefined;
  onReadPng: ((source: PromptSource) => void) | undefined;
  onUseAsReference: ((image: GeneratedImage) => void) | undefined;
  onInpaint: ((image: GeneratedImage) => void) | undefined;
  onOpenDisclaimer: (() => void) | undefined;
  nsfwCheckEnabled: boolean;
  nsfwModel: NsfwModelId;
}

export interface WorkbenchGenerationSession {
  generation: GenerationSettings;
  onGenerationChange: (patch: Partial<GenerationSettings>) => void;
  onClearSeed: () => void;
  generator: Generator;
  token: TokenState;
  blocker: string | null;
  onGenerate: () => void;
  anlas: AnlasState | undefined;
  provider: GenerationProviderId;
  localModel: LocalPromptModel;
  sdServerUrl: string;
  onOpenSettings: () => void;
  referenceCount: number;
  activeReferences: readonly PreciseReferenceItem[];
  onDisableReference: (() => void) | undefined;
  onOpenReferenceTab: (() => void) | undefined;
  inpaintSession: InpaintSession | null;
  onResumeInpaint: (() => void) | undefined;
  onDisableInpaint: (() => void) | undefined;
}

export interface WorkbenchPromptsSession {
  basePrompt: string;
  characterPrompts: CharacterPrompt[];
  negativePrompt: string;
  syntax: WeightSyntax;
  onSyntaxChange: (syntax: WeightSyntax) => void;
  onCopy: (text: string, label: string) => void;
  mode: GenerationSettings['mode'];
  characterNegative: string;
  provider: GenerationProviderId;
  localModel: LocalPromptModel;
  localPrompt?: LocalPromptResult;
}

export type WorkbenchReferenceControls =
  | {
      available: true;
      reference: ReferenceImageStore;
      inpaint: InpaintSessionStore;
      onStartInpaintFile: (file: File) => void;
      onResumeInpaint: () => void;
      onToggleInpaintEnabled: (enabled: boolean) => void;
      onDiscardInpaint: () => void;
    }
  | {
      available: false;
      reason: 'tutorial' | 'local';
    };

export interface WorkbenchDockSession {
  referenceActive: boolean;
  referenceCount: number;
  history: ComponentProps<typeof HistoryControls>;
  error: string | null;
  onDismissError: () => void;
  referenceControls: WorkbenchReferenceControls;
}

export interface WorkbenchSession {
  mode: WorkbenchMode;
  splitterDisabled: boolean;
  editor: WorkbenchEditorSession;
  images: WorkbenchImagesSession;
  prompts: WorkbenchPromptsSession;
  generation: WorkbenchGenerationSession;
  dock: WorkbenchDockSession;
}

export interface LiveWorkbenchInput {
  workspace: Workspace;
  dispatch: (action: WorkspaceAction, extras?: UndoExtras) => void;
  onApplyPresetLoad: (preset: Preset, current: EditorSnapshot) => void;
  loaded: boolean;
  dictionary: Dictionary;
  presets: PresetStore;
  syntax: WeightSyntax;
  onSyntaxChange: (syntax: WeightSyntax) => void;
  characterNegative: string;
  onCharacterNegativeChange: (value: string) => void;
  settingsReady: boolean;
  generation: GenerationSettings;
  onGenerationChange: (patch: Partial<GenerationSettings>) => void;
  onClearSeed: () => void;
  provider: GenerationProviderId;
  localModel: LocalPromptModel;
  sdServerUrl: string;
  localPrompt: LocalPromptResult;
  token: TokenState;
  anlas: AnlasState | undefined;
  generator: Generator;
  blocker: string | null;
  onGenerate: () => void;
  onOpenSettings: () => void;
  onOpenDisclaimer: () => void;
  onPickPng: (() => void) | undefined;
  onReadPng: (source: PromptSource) => void;
  onUseSeed: (seed: number) => void;
  onUseAsReference: (image: GeneratedImage) => void;
  onStartInpaintFromImage: (image: GeneratedImage) => void;
  onStartInpaintFromFile: (file: File) => void;
  onResumeInpaint: () => void;
  onToggleInpaintEnabled: (enabled: boolean) => void;
  onDiscardInpaint: () => void;
  onDisableInpaint: () => void;
  onOpenReferenceTab: () => void;
  imageStore: ImageStore;
  referenceImage: ReferenceImageStore;
  inpaint: InpaintSessionStore;
  history: ComponentProps<typeof HistoryControls>;
}

export interface TutorialWorkbenchInput {
  sandbox: TutorialSandbox;
  onOpenSettings: () => void;
}

export interface UseWorkbenchSessionArgs {
  mode: WorkbenchMode;
  live: LiveWorkbenchInput;
  tutorial: TutorialWorkbenchInput;
  onCopy: (text: string, label: string) => void;
  notify: (message: string) => void;
  nsfwCheckEnabled: boolean;
  nsfwModel: NsfwModelId;
}

const noop = () => {};
const noopAsync = async () => {};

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

const LOCAL_UNAVAILABLE_REFERENCE_CONTROLS: WorkbenchReferenceControls = {
  available: false,
  reason: 'local',
};

/**
 * 通常用とチュートリアル練習用のワークベンチ入力を一箇所で組み立てる。
 * 練習用セッションでは本番ストア・本番 `generator.generate` を一切参照しない。
 */
export function useWorkbenchSession({
  mode,
  live,
  tutorial,
  onCopy,
  notify,
  nsfwCheckEnabled,
  nsfwModel,
}: UseWorkbenchSessionArgs): WorkbenchSession {
  const isTutorial = mode === 'tutorial';
  const sandbox = tutorial.sandbox;

  const selectedWorkspace = isTutorial ? sandbox.workspace : live.workspace;
  const selectedSyntax = isTutorial ? sandbox.syntax : live.syntax;
  const prompts = useDerivedPrompts(selectedWorkspace, selectedSyntax);

  // 本番 `generator` をスプレッドしないことで、練習時に `generate` が本番 API へ漏れないようにする。
  const tutorialGenerator = useMemo<Generator>(
    () => ({
      generating: sandbox.generating,
      error: null,
      generate: noopAsync,
      cancel: sandbox.cancelGenerate,
      dismissError: noop,
    }),
    [sandbox.generating, sandbox.cancelGenerate],
  );

  const liveSession = useMemo<WorkbenchSession>(() => {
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
  }, [live, notify, nsfwCheckEnabled, nsfwModel, onCopy, prompts]);

  const tutorialSession = useMemo<WorkbenchSession>(() => {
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
        onOpenSettings: tutorial.onOpenSettings,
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
  }, [notify, nsfwCheckEnabled, nsfwModel, onCopy, prompts, sandbox, tutorial.onOpenSettings, tutorialGenerator]);

  return isTutorial ? tutorialSession : liveSession;
}

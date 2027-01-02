import { type ComponentProps, useMemo } from 'react';
import type { HistoryControls } from '../components/HistoryControls';
import type { PromptSource } from '../components/PromptImportDialog';
import type { GenerationSettings } from '../lib/generation';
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
import { buildLiveWorkbenchSession } from './buildLiveWorkbenchSession';
import { buildTutorialWorkbenchSession } from './buildTutorialWorkbenchSession';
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

  const liveSession = useMemo<WorkbenchSession>(
    () =>
      buildLiveWorkbenchSession({
        live,
        prompts,
        notify,
        onCopy,
        nsfwCheckEnabled,
        nsfwModel,
      }),
    [live, notify, nsfwCheckEnabled, nsfwModel, onCopy, prompts],
  );

  const tutorialSession = useMemo<WorkbenchSession>(
    () =>
      buildTutorialWorkbenchSession({
        sandbox,
        onOpenSettings: tutorial.onOpenSettings,
        tutorialGenerator,
        prompts,
        notify,
        onCopy,
        nsfwCheckEnabled,
        nsfwModel,
      }),
    [notify, nsfwCheckEnabled, nsfwModel, onCopy, prompts, sandbox, tutorial.onOpenSettings, tutorialGenerator],
  );

  return isTutorial ? tutorialSession : liveSession;
}

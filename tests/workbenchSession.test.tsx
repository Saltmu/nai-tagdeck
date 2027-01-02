// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useWorkbenchSession,
  type LiveWorkbenchInput,
  type TutorialSandbox,
  type WorkbenchMode,
  type WorkbenchSession,
} from '../src/hooks/useWorkbenchSession';
import { DEFAULT_GENERATION } from '../src/lib/generation';
import { emptyWorkspace } from '../src/lib/workspace';
import type { Workspace } from '../src/types';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function makeWorkspace(baseTag: string, charTag: string, negTag: string): Workspace {
  const ws = emptyWorkspace();
  ws.base.quality = [{ id: 'b1', tag: baseTag, enabled: true, weight: 1.1 }];
  ws.characters = [
    {
      id: 'c1',
      name: 'Char 1',
      enabled: true,
      tags: {
        ...emptyWorkspace().base,
        outfit: [{ id: 'ct1', tag: charTag, enabled: true, weight: 1 }],
      },
    },
  ];
  ws.negative = [{ id: 'n1', tag: negTag, enabled: true, weight: 1 }];
  return ws;
}

function makeLiveInput(): LiveWorkbenchInput {
  const workspace = makeWorkspace('live_quality', 'live_char', 'live_neg');
  return {
    workspace,
    dispatch: vi.fn(),
    onApplyPresetLoad: vi.fn(),
    loaded: true,
    dictionary: {
      entries: [],
      loaded: true,
      error: null,
      save: vi.fn(async () => {}),
      saveMany: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
      importEntries: vi.fn(async () => 0),
      restoreInitial: vi.fn(async () => 0),
    },
    presets: {
      presets: [],
      persistence: [],
      setPresets: vi.fn(),
      activeId: null,
      setActiveId: vi.fn(),
    },
    syntax: 'numeric',
    onSyntaxChange: vi.fn(),
    characterNegative: 'live_char_neg',
    onCharacterNegativeChange: vi.fn(),
    settingsReady: true,
    generation: { ...DEFAULT_GENERATION, seed: 42 },
    onGenerationChange: vi.fn(),
    onClearSeed: vi.fn(),
    provider: 'novelai',
    localModel: 'sdxl',
    sdServerUrl: 'http://127.0.0.1:8368',
    localPrompt: { prompt: '(live_quality:1.1), live_char', negativePrompt: 'live_neg' },
    token: { token: 'live-token', storage: 'session', save: vi.fn(() => true), clear: vi.fn() },
    anlas: { status: 'unset', subscription: null, error: null, loading: false, refresh: vi.fn() },
    generator: {
      generating: false,
      error: 'live-error',
      generate: vi.fn(async () => {}),
      cancel: vi.fn(),
      dismissError: vi.fn(),
    },
    blocker: null,
    onGenerate: vi.fn(),
    onOpenSettings: vi.fn(),
    onOpenDisclaimer: vi.fn(),
    onPickPng: vi.fn(),
    onReadPng: vi.fn(),
    onUseSeed: vi.fn(),
    onUseAsReference: vi.fn(),
    onStartInpaintFromImage: vi.fn(),
    onStartInpaintFromFile: vi.fn(),
    onResumeInpaint: vi.fn(),
    onToggleInpaintEnabled: vi.fn(),
    onDiscardInpaint: vi.fn(),
    onDisableInpaint: vi.fn(),
    onOpenReferenceTab: vi.fn(),
    imageStore: {
      images: [
        {
          id: 'live-img-1',
          url: 'blob:live',
          blob: new Blob(['live'], { type: 'image/png' }),
          seed: 42,
          width: 832,
          height: 1216,
          prompt: 'live_quality',
          characterPrompts: [],
          createdAt: 1,
          downloaded: false,
          pinned: false,
        },
      ],
      evictedCount: 2,
      add: vi.fn(),
      remove: vi.fn(),
      clear: vi.fn(),
      markDownloaded: vi.fn(),
      togglePinned: vi.fn(),
      dismissEviction: vi.fn(),
    },
    referenceImage: {
      items: [],
      activeItems: [],
      loading: false,
      error: null,
      addFromFile: vi.fn(async () => true),
      addFromFiles: vi.fn(async () => 0),
      addFromBlob: vi.fn(async () => true),
      replaceFromFile: vi.fn(async () => true),
      replaceFromBlob: vi.fn(async () => true),
      moveItem: vi.fn(),
      setType: vi.fn(),
      setStrength: vi.fn(),
      setEnabled: vi.fn(),
      disableAll: vi.fn(),
      remove: vi.fn(),
      clear: vi.fn(),
      dismissError: vi.fn(),
    },
    inpaint: {
      session: null,
      activeSession: null,
      open: false,
      loading: false,
      error: null,
      startFromBlob: vi.fn(async () => true),
      startFromFile: vi.fn(async () => true),
      resume: vi.fn(),
      close: vi.fn(),
      confirm: vi.fn(() => true),
      discard: vi.fn(),
      setEnabled: vi.fn(),
      pushStroke: vi.fn(),
      undoMask: vi.fn(),
      redoMask: vi.fn(),
      clearMask: vi.fn(),
      setStrength: vi.fn(),
      setAddOriginalImage: vi.fn(),
      setBrushRadius: vi.fn(),
      setMaskColor: vi.fn(),
      setMaskOpacity: vi.fn(),
      dismissError: vi.fn(),
    },
    history: {
      canUndo: true,
      canRedo: false,
      undo: vi.fn(),
      redo: vi.fn(),
      status: 'undo ready',
    },
  };
}

function makeSandbox(): TutorialSandbox {
  const workspace = makeWorkspace('tutorial_quality', 'tutorial_char', 'tutorial_neg');
  return {
    workspace,
    dispatch: vi.fn(),
    dictionary: {
      entries: [],
      loaded: true,
      error: null,
      save: vi.fn(async () => {}),
      saveMany: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
      importEntries: vi.fn(async () => 0),
      restoreInitial: vi.fn(async () => 0),
    },
    presets: {
      presets: [],
      persistence: [],
      setPresets: vi.fn(),
      activeId: null,
      setActiveId: vi.fn(),
    },
    token: { token: 'tutorial-token', storage: 'session', save: vi.fn(() => true), clear: vi.fn() },
    generation: { ...DEFAULT_GENERATION, seed: 99 },
    updateGeneration: vi.fn(),
    applySeed: vi.fn(),
    clearSeed: vi.fn(),
    syntax: 'brace',
    setSyntax: vi.fn(),
    characterNegative: 'tutorial_char_neg',
    setCharacterNegative: vi.fn(),
    images: [
      {
        id: 'tut-img-1',
        url: 'blob:tut',
        blob: new Blob(['tut'], { type: 'image/png' }),
        seed: 99,
        width: 832,
        height: 1216,
        prompt: 'tutorial_quality',
        characterPrompts: [],
        createdAt: 2,
        downloaded: false,
        pinned: false,
      },
    ],
    generating: true,
    simulateGenerate: vi.fn(),
    cancelGenerate: vi.fn(),
    togglePinned: vi.fn(),
    removeImage: vi.fn(),
    clearImages: vi.fn(),
    markDownloaded: vi.fn(),
  };
}

let root: Root;

beforeEach(() => {
  root = createRoot(document.createElement('div'));
});

afterEach(async () => {
  await act(async () => root.unmount());
});

describe('useWorkbenchSession', () => {
  it('isolates tutorial operations from live stores and never leaks live generator.generate', async () => {
    const live = makeLiveInput();
    const sandbox = makeSandbox();
    const onTutorialOpenSettings = vi.fn();
    let latest!: WorkbenchSession;

    function Harness({ mode }: { mode: WorkbenchMode }) {
      latest = useWorkbenchSession({
        mode,
        live,
        tutorial: { sandbox, onOpenSettings: onTutorialOpenSettings },
        onCopy: vi.fn(),
        notify: vi.fn(),
        nsfwCheckEnabled: true,
        nsfwModel: 'MobileNetV2',
      });
      return null;
    }

    const renderMode = async (mode: WorkbenchMode) => {
      await act(async () => {
        root.render(
          <StrictMode>
            <Harness mode={mode} />
          </StrictMode>,
        );
      });
    };

    await renderMode('live');
    expect(latest.mode).toBe('live');
    expect(latest.splitterDisabled).toBe(false);
    expect(latest.prompts.basePrompt).toBe('1.1::live_quality::');
    expect(latest.prompts.characterPrompts[0]?.prompt).toBe('live_char');
    expect(latest.prompts.negativePrompt).toBe('live_neg');
    expect(latest.dock.referenceControls.available).toBe(true);
    expect(latest.dock.error).toBe('live-error');
    expect(latest.images.images[0]?.id).toBe('live-img-1');
    expect(latest.generation.onGenerate).toBe(live.onGenerate);

    await renderMode('tutorial');
    expect(latest.mode).toBe('tutorial');
    expect(latest.splitterDisabled).toBe(true);
    expect(latest.prompts.basePrompt).toContain('tutorial_quality');
    expect(latest.prompts.characterPrompts[0]?.prompt).toBe('tutorial_char');
    expect(latest.prompts.negativePrompt).toBe('tutorial_neg');
    expect(latest.editor.onApplyPresetLoad).toBeUndefined();
    expect(latest.editor.onPickPng).toBeUndefined();
    expect(latest.editor.onReadPng).toBeUndefined();
    expect(latest.images.onPickPng).toBeUndefined();
    expect(latest.images.onReadPng).toBeUndefined();
    expect(latest.images.onUseAsReference).toBeUndefined();
    expect(latest.images.onInpaint).toBeUndefined();
    expect(latest.images.onOpenDisclaimer).toBeUndefined();
    expect(latest.images.evictedCount).toBe(0);
    expect(latest.images.images[0]?.id).toBe('tut-img-1');
    expect(latest.generation.anlas).toBeUndefined();
    expect(latest.generation.onDisableReference).toBeUndefined();
    expect(latest.generation.onOpenReferenceTab).toBeUndefined();
    expect(latest.generation.onResumeInpaint).toBeUndefined();
    expect(latest.generation.onDisableInpaint).toBeUndefined();
    expect(latest.dock.referenceControls.available).toBe(false);
    expect(latest.dock.error).toBeNull();
    expect(latest.dock.history.canUndo).toBe(false);
    expect(latest.dock.history.canRedo).toBe(false);

    // チュートリアル側の生成・解除・編集・画像削除・シード適用・設定移動を呼んでも本番側は一切呼ばれない
    await act(async () => {
      await latest.generation.generator.generate({
        token: 'x',
        prompt: 'p',
        negative: 'n',
        characters: [],
        settings: DEFAULT_GENERATION,
      });
    });
    latest.generation.onGenerate();
    latest.generation.generator.cancel();
    latest.generation.onClearSeed();
    latest.generation.onOpenSettings();
    latest.editor.dispatch({ type: 'toggle', target: 'base', category: 'quality', id: 'b1' });
    latest.images.onRemove('tut-img-1');
    latest.images.onUseSeed(123);

    expect(live.generator.generate).not.toHaveBeenCalled();
    expect(live.onGenerate).not.toHaveBeenCalled();
    expect(live.generator.cancel).not.toHaveBeenCalled();
    expect(live.onClearSeed).not.toHaveBeenCalled();
    expect(live.onOpenSettings).not.toHaveBeenCalled();
    expect(live.dispatch).not.toHaveBeenCalled();
    expect(live.imageStore.remove).not.toHaveBeenCalled();
    expect(live.onUseSeed).not.toHaveBeenCalled();
    expect(sandbox.simulateGenerate).toHaveBeenCalledTimes(1);
    expect(sandbox.cancelGenerate).toHaveBeenCalledTimes(1);
    expect(sandbox.clearSeed).toHaveBeenCalledTimes(1);
    expect(sandbox.dispatch).toHaveBeenCalledTimes(1);
    expect(sandbox.removeImage).toHaveBeenCalledWith('tut-img-1');
    expect(sandbox.applySeed).toHaveBeenCalledWith(123);
    expect(onTutorialOpenSettings).toHaveBeenCalledTimes(1);

    // 通常モードへ戻ると本番の状態と操作がそのまま復元される
    await renderMode('live');
    expect(latest.mode).toBe('live');
    expect(latest.splitterDisabled).toBe(false);
    expect(latest.prompts.basePrompt).toBe('1.1::live_quality::');
    expect(latest.images.images[0]?.id).toBe('live-img-1');
    expect(latest.dock.referenceControls.available).toBe(true);
    expect(latest.generation.onGenerate).toBe(live.onGenerate);
    expect(latest.generation.generator).toBe(live.generator);
  });

  it('sets referenceControls unavailable reason to local for sd-server live session', async () => {
    const live = { ...makeLiveInput(), provider: 'sd-server' as const };
    const sandbox = makeSandbox();
    let latest!: WorkbenchSession;

    function Harness() {
      latest = useWorkbenchSession({
        mode: 'live',
        live,
        tutorial: { sandbox, onOpenSettings: vi.fn() },
        onCopy: vi.fn(),
        notify: vi.fn(),
        nsfwCheckEnabled: false,
        nsfwModel: 'MobileNetV2',
      });
      return null;
    }

    await act(async () => root.render(<Harness />));
    expect(latest.mode).toBe('live');
    expect(latest.dock.referenceControls).toEqual({ available: false, reason: 'local' });
  });
});

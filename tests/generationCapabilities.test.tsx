// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGenerationProvider, type GenerationProviderSelection } from '../src/hooks/useGenerationProvider';
import {
  useWorkbenchSession,
  type LiveWorkbenchInput,
  type TutorialSandbox,
  type WorkbenchSession,
} from '../src/hooks/useWorkbenchSession';
import { DEFAULT_GENERATION } from '../src/lib/generation';
import { getGenerationCapabilities } from '../src/lib/generationCapabilities';
import { emptyMaskHistory } from '../src/lib/inpaint';
import { novelaiGenerationProvider } from '../src/lib/novelaiProvider';
import { emptyWorkspace } from '../src/lib/workspace';
import type { Settings } from '../src/types';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function makeLiveInput(overrides: Partial<LiveWorkbenchInput> = {}): LiveWorkbenchInput {
  const workspace = emptyWorkspace();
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
    characterNegative: '',
    onCharacterNegativeChange: vi.fn(),
    settingsReady: true,
    generation: { ...DEFAULT_GENERATION, size: 'custom', customWidth: 896, customHeight: 1152 },
    onGenerationChange: vi.fn(),
    onClearSeed: vi.fn(),
    provider: 'novelai',
    localModel: 'sdxl',
    sdServerUrl: 'http://127.0.0.1:8368',
    localPrompt: { prompt: '', negativePrompt: '' },
    token: { token: 'pst-test', storage: 'session', save: vi.fn(() => true), clear: vi.fn() },
    anlas: { status: 'unset', subscription: null, error: null, loading: false, refresh: vi.fn() },
    generator: {
      generating: false,
      error: null,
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
      images: [],
      evictedCount: 0,
      add: vi.fn(),
      remove: vi.fn(),
      clear: vi.fn(),
      markDownloaded: vi.fn(),
      togglePinned: vi.fn(),
      dismissEviction: vi.fn(),
    },
    referenceImage: {
      items: [],
      activeItems: [
        {
          id: 'ref-1',
          previewUrl: 'blob:ref',
          blob: new Blob(['r'], { type: 'image/png' }),
          name: 'ref.png',
          type: 'character',
          strength: 1,
          enabled: true,
        },
      ],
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
      activeSession: {
        name: 'test',
        sourceBlob: new Blob(['s'], { type: 'image/png' }),
        sourceUrl: 'blob:src',
        width: 512,
        height: 768,
        originalWidth: 512,
        originalHeight: 768,
        resized: false,
        maskHistory: emptyMaskHistory(),
        strength: 0.7,
        addOriginalImage: false,
        brushRadius: 24,
        maskColor: 'red',
        maskOpacity: 0.5,
        enabled: true,
      },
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
      canUndo: false,
      canRedo: false,
      undo: vi.fn(),
      redo: vi.fn(),
      status: '',
    },
    ...overrides,
  };
}

function makeSandbox(): TutorialSandbox {
  return {
    workspace: emptyWorkspace(),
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
    token: { token: null, storage: 'session', save: vi.fn(() => true), clear: vi.fn() },
    generation: DEFAULT_GENERATION,
    updateGeneration: vi.fn(),
    applySeed: vi.fn(),
    clearSeed: vi.fn(),
    syntax: 'numeric',
    setSyntax: vi.fn(),
    characterNegative: '',
    setCharacterNegative: vi.fn(),
    images: [],
    generating: false,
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

describe('getGenerationCapabilities', () => {
  it('returns capability flags for each provider', () => {
    expect(getGenerationCapabilities('novelai')).toEqual({
      requiresToken: true,
      supportsAnlas: true,
      supportsPreciseReference: true,
      supportsInpaint: true,
      supportsCharacterPosition: true,
    });
    expect(getGenerationCapabilities('sd-server')).toEqual({
      requiresToken: false,
      supportsAnlas: false,
      supportsPreciseReference: false,
      supportsInpaint: false,
      supportsCharacterPosition: false,
    });
  });
});

describe('useGenerationProvider', () => {
  it('memoizes provider selection and updates local provider on URL or model changes', async () => {
    let latest!: GenerationProviderSelection;

    function Harness({
      settings,
    }: {
      settings: Pick<Settings, 'generationProvider' | 'sdServerUrl' | 'localModel'>;
      tick?: number;
    }) {
      latest = useGenerationProvider(settings);
      return null;
    }

    const renderWith = async (
      settings: Pick<Settings, 'generationProvider' | 'sdServerUrl' | 'localModel'>,
      tick = 0,
    ) => {
      await act(async () => {
        root.render(<Harness settings={settings} tick={tick} />);
      });
    };

    await renderWith({ generationProvider: 'novelai', sdServerUrl: 'http://127.0.0.1:8368', localModel: 'sdxl' });
    expect(latest.activeProvider).toBe(novelaiGenerationProvider);
    expect(latest.capabilities.supportsAnlas).toBe(true);

    await renderWith({ generationProvider: 'sd-server', sdServerUrl: 'http://127.0.0.1:8368', localModel: 'sdxl' }, 1);
    const localInitial = latest.activeProvider;
    expect(localInitial).not.toBe(novelaiGenerationProvider);
    expect(latest.capabilities.supportsAnlas).toBe(false);

    // Unrelated rerender keeps the exact same provider instance
    await renderWith({ generationProvider: 'sd-server', sdServerUrl: 'http://127.0.0.1:8368', localModel: 'sdxl' }, 2);
    expect(latest.activeProvider).toBe(localInitial);

    // Changing URL creates a new provider instance
    await renderWith({ generationProvider: 'sd-server', sdServerUrl: 'http://127.0.0.1:9000', localModel: 'sdxl' }, 3);
    const localNewUrl = latest.activeProvider;
    expect(localNewUrl).not.toBe(localInitial);

    // Changing localModel creates a new provider instance
    await renderWith({ generationProvider: 'sd-server', sdServerUrl: 'http://127.0.0.1:9000', localModel: 'anima' }, 4);
    expect(latest.activeProvider).not.toBe(localNewUrl);

    // Switching back to novelai returns the singleton again
    await renderWith({ generationProvider: 'novelai', sdServerUrl: 'http://127.0.0.1:9000', localModel: 'anima' }, 5);
    expect(latest.activeProvider).toBe(novelaiGenerationProvider);
    expect(latest.capabilities.supportsAnlas).toBe(true);
  });
});

describe('useWorkbenchSession capabilities gating', () => {
  it('switches novelai -> sd-server -> novelai without discarding reference or inpaint data', async () => {
    const baseLive = makeLiveInput();
    const sandbox = makeSandbox();
    let latest!: WorkbenchSession;

    function Harness({ provider }: { provider: 'novelai' | 'sd-server' }) {
      latest = useWorkbenchSession({
        mode: 'live',
        live: { ...baseLive, provider },
        tutorial: { sandbox, onOpenSettings: vi.fn() },
        onCopy: vi.fn(),
        notify: vi.fn(),
        nsfwCheckEnabled: false,
        nsfwModel: 'MobileNetV2',
      });
      return null;
    }

    await act(async () => root.render(<Harness provider="novelai" />));
    expect(latest.generation.referenceCount).toBe(1);
    expect(latest.generation.inpaintSession?.name).toBe('test');
    expect(latest.images.pendingSize).toEqual({ width: 512, height: 768 });
    expect(latest.generation.anlas).toBe(baseLive.anlas);
    expect(latest.dock.referenceControls.available).toBe(true);

    await act(async () => root.render(<Harness provider="sd-server" />));
    expect(latest.generation.referenceCount).toBe(0);
    expect(latest.generation.inpaintSession).toBeNull();
    expect(latest.images.pendingSize).toEqual({ width: 896, height: 1152 });
    expect(latest.generation.anlas).toBeUndefined();
    expect(latest.images.onUseAsReference).toBeUndefined();
    expect(latest.images.onInpaint).toBeUndefined();
    expect(latest.dock.referenceControls).toEqual({ available: false, reason: 'local' });

    await act(async () => root.render(<Harness provider="novelai" />));
    expect(latest.generation.referenceCount).toBe(1);
    expect(latest.generation.inpaintSession?.name).toBe('test');
    expect(latest.images.pendingSize).toEqual({ width: 512, height: 768 });
    expect(latest.generation.anlas).toBe(baseLive.anlas);
    expect(latest.dock.referenceControls.available).toBe(true);
  });
});

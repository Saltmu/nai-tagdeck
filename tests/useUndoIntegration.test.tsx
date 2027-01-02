// @vitest-environment jsdom
import { act, useReducer, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUndoIntegration } from '../src/hooks/useUndoIntegration';
import { DEFAULT_GENERATION, type GenerationSettings } from '../src/lib/generation';
import { DEFAULT_SETTINGS } from '../src/lib/settings';
import { emptyWorkspace, workspaceReducer } from '../src/lib/workspace';
import type { Settings } from '../src/types';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe('useUndoIntegration', () => {
  let root: Root;

  beforeEach(() => {
    root = createRoot(document.createElement('div'));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('restores activePreset, explicit empty characterNegativePrompt, and generation without writing back provider', async () => {
    const updateSettings = vi.fn();
    const updateGeneration = vi.fn();
    let latest!: ReturnType<typeof useUndoIntegration>;
    let setSettingsState!: (s: Settings) => void;
    let setGenerationState!: (g: GenerationSettings) => void;
    let setActivePresetState!: (id: string | null) => void;
    let currentPreset: string | null = 'preset-1';

    function Harness() {
      const [workspace, rawDispatch] = useReducer(workspaceReducer, undefined, emptyWorkspace);
      const [activeId, setActiveId] = useState<string | null>('preset-1');
      currentPreset = activeId;
      setActivePresetState = setActiveId;
      const settingsRef = useRef<Settings>({
        ...DEFAULT_SETTINGS,
        characterNegativePrompt: '',
        generationProvider: 'novelai',
      });
      const generationRef = useRef<GenerationSettings>({ ...DEFAULT_GENERATION, steps: 20 });
      setSettingsState = (s) => {
        settingsRef.current = s;
      };
      setGenerationState = (g) => {
        generationRef.current = g;
      };
      latest = useUndoIntegration({
        workspace,
        rawDispatch,
        settingsRef,
        generationRef,
        updateSettings,
        updateGeneration,
        activeId,
        setActiveId,
        disabled: false,
      });
      return null;
    }

    await act(async () => root.render(<Harness />));

    // Apply action with extras (characterNegativePrompt and generation)
    await act(async () => {
      latest.dispatch(
        { type: 'add', target: 'base', category: 'quality', tag: 'masterpiece' },
        { characterNegativePrompt: 'changed', generation: { steps: 30 } },
      );
    });
    expect(updateSettings).toHaveBeenCalledWith({ characterNegativePrompt: 'changed' });
    expect(updateGeneration).toHaveBeenCalledWith({ steps: 30 });

    // Switch provider and active preset after the edit; undo must restore negative='', generation, and preset-1 without touching provider
    setSettingsState({
      ...DEFAULT_SETTINGS,
      characterNegativePrompt: 'changed',
      generationProvider: 'sd-server',
    });
    setGenerationState({ ...DEFAULT_GENERATION, steps: 30 });
    await act(async () => setActivePresetState('preset-2'));
    expect(currentPreset).toBe('preset-2');
    updateSettings.mockClear();
    updateGeneration.mockClear();

    await act(async () => latest.tagUndo.undo());
    expect(updateSettings).toHaveBeenCalledTimes(1);
    expect(updateSettings).toHaveBeenCalledWith({ characterNegativePrompt: '' });
    expect(updateSettings.mock.calls[0]?.[0]).not.toHaveProperty('generationProvider');
    expect(updateGeneration).toHaveBeenCalledWith({ steps: 20 });
    expect(currentPreset).toBe('preset-1');

    // Redo reapplies extras and restores preset-2 without writing provider
    updateSettings.mockClear();
    updateGeneration.mockClear();
    await act(async () => latest.tagUndo.redo());
    expect(updateSettings).toHaveBeenCalledWith({ characterNegativePrompt: 'changed' });
    expect(updateSettings.mock.calls[0]?.[0]).not.toHaveProperty('generationProvider');
    expect(updateGeneration).toHaveBeenCalledWith({ steps: 30 });
    expect(currentPreset).toBe('preset-2');
  });

  it('does not update settings when characterNegativePrompt extra is undefined and clears history synchronously on replaceWithoutHistory', async () => {
    const updateSettings = vi.fn();
    const updateGeneration = vi.fn();
    let latest!: ReturnType<typeof useUndoIntegration>;

    function Harness({ disabled }: { disabled: boolean }) {
      const [workspace, rawDispatch] = useReducer(workspaceReducer, undefined, emptyWorkspace);
      const [activeId, setActiveId] = useState<string | null>(null);
      const settingsRef = useRef<Settings>({ ...DEFAULT_SETTINGS, characterNegativePrompt: 'keep-me' });
      const generationRef = useRef<GenerationSettings>({ ...DEFAULT_GENERATION });
      latest = useUndoIntegration({
        workspace,
        rawDispatch,
        settingsRef,
        generationRef,
        updateSettings,
        updateGeneration,
        activeId,
        setActiveId,
        disabled,
      });
      return null;
    }

    await act(async () => root.render(<Harness disabled={false} />));

    await act(async () => {
      latest.dispatch(
        { type: 'add', target: 'base', category: 'quality', tag: '1girl' },
        { generation: { steps: 35 } },
      );
    });
    expect(updateSettings).not.toHaveBeenCalled();
    expect(updateGeneration).toHaveBeenCalledTimes(1);
    expect(latest.tagUndo.canUndo).toBe(true);
    updateGeneration.mockClear();

    // Immediately replace without history, then dispatch Ctrl+Z before any rerender
    await act(async () => {
      latest.replaceWithoutHistory({ type: 'commit', workspace: emptyWorkspace() });
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true }));
    });
    expect(latest.tagUndo.canUndo).toBe(false);
    expect(latest.tagUndo.canRedo).toBe(false);
    expect(updateGeneration).not.toHaveBeenCalled();

    // When disabled=true, Ctrl+Z is suppressed
    await act(async () => root.render(<Harness disabled />));
    await act(async () => {
      latest.dispatch({ type: 'add', target: 'base', category: 'quality', tag: 'sky' });
    });
    expect(latest.tagUndo.canUndo).toBe(true);
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true }));
    });
    expect(latest.tagUndo.canUndo).toBe(true);
  });
});

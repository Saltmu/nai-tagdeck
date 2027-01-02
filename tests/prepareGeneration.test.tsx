// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGenerationControls } from '../src/hooks/useGenerationControls';
import type { Generator } from '../src/hooks/useGenerator';
import type { InpaintSession } from '../src/hooks/useInpaintSession';
import { DEFAULT_GENERATION } from '../src/lib/generation';
import { emptyMaskHistory } from '../src/lib/inpaint';
import { prepareGeneration, type PrepareGenerationInput } from '../src/lib/prepareGeneration';
import type { PreciseReferenceItem } from '../src/lib/referenceImage';
import { DEFAULT_SETTINGS } from '../src/lib/settings';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const sampleRef: PreciseReferenceItem = {
  id: 'ref-1',
  blob: new Blob(['ref'], { type: 'image/png' }),
  previewUrl: 'blob:ref',
  name: 'ref.png',
  type: 'character',
  strength: 1,
  enabled: true,
};

const sampleInpaint: InpaintSession = {
  sourceBlob: new Blob(['src'], { type: 'image/png' }),
  sourceUrl: 'blob:src',
  width: 512,
  height: 768,
  originalWidth: 512,
  originalHeight: 768,
  resized: false,
  name: 'inpaint.png',
  maskHistory: emptyMaskHistory(),
  strength: 0.7,
  addOriginalImage: false,
  brushRadius: 24,
  maskColor: 'red',
  maskOpacity: 0.5,
  enabled: true,
};

function makeBaseInput(overrides: Partial<PrepareGenerationInput> = {}): PrepareGenerationInput {
  return {
    token: 'pst-test-token',
    basePrompt: '1girl',
    characterPrompts: [],
    negativePrompt: 'lowres',
    settings: {
      generationProvider: 'novelai',
      sdServerUrl: 'http://127.0.0.1:8368',
      characterNegativePrompt: 'default_char_neg',
    },
    generation: DEFAULT_GENERATION,
    ...overrides,
  };
}

describe('prepareGeneration', () => {
  it('prioritizes sd-server URL error over empty prompt and requests settings navigation', () => {
    const res = prepareGeneration(
      makeBaseInput({
        basePrompt: '',
        localPrompt: { prompt: '', negativePrompt: '' },
        settings: {
          generationProvider: 'sd-server',
          sdServerUrl: 'not-a-url',
          characterNegativePrompt: 'default_char_neg',
        },
      }),
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.openSettings).toBe(true);
      expect(res.durationMs).toBe(3500);
      expect(res.message).toContain('設定タブで確認してください');
    }
  });

  it('strips token, references, inpaintSource, and characters for sd-server and preserves nullish fallback for localPrompt', () => {
    const res = prepareGeneration(
      makeBaseInput({
        token: 'pst-secret',
        basePrompt: 'fallback_base',
        negativePrompt: 'fallback_neg',
        localPrompt: { prompt: '', negativePrompt: '' },
        characterPrompts: [{ id: 'c1', name: 'Char 1', prompt: 'char1', negative: 'neg1', center: { x: 0.2, y: 0.8 } }],
        activeReferences: [sampleRef],
        activeInpaint: sampleInpaint,
        settings: {
          generationProvider: 'sd-server',
          sdServerUrl: 'http://127.0.0.1:8368',
          characterNegativePrompt: 'default_char_neg',
        },
      }),
    );
    // Explicit empty string from localPrompt is NOT nullish, so it counts as missing prompt
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.blocker).toBe('ON のタグがありません');
      expect(res.openSettings).toBe(false);
    }

    const okRes = prepareGeneration(
      makeBaseInput({
        token: 'pst-secret',
        basePrompt: 'fallback_base',
        negativePrompt: 'fallback_neg',
        localPrompt: { prompt: 'local_prompt', negativePrompt: '' },
        characterPrompts: [{ id: 'c1', name: 'Char 1', prompt: 'char1', negative: 'neg1', center: { x: 0.2, y: 0.8 } }],
        activeReferences: [sampleRef],
        activeInpaint: sampleInpaint,
        settings: {
          generationProvider: 'sd-server',
          sdServerUrl: 'http://127.0.0.1:8368',
          characterNegativePrompt: 'default_char_neg',
        },
      }),
    );
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.input).toEqual({
        prompt: 'local_prompt',
        negative: '',
        characters: [],
        settings: DEFAULT_GENERATION,
      });
      expect('token' in okRes.input).toBe(false);
      expect('references' in okRes.input).toBe(false);
      expect('inpaintSource' in okRes.input).toBe(false);
    }
  });

  it('prioritizes missing token on NovelAI and distinguishes empty base in anime vs furry mode', () => {
    const noToken = prepareGeneration(makeBaseInput({ token: null, basePrompt: '' }));
    expect(noToken).toEqual({
      ok: false,
      blocker: 'トークンが未設定です',
      message: 'トークンが未設定です。設定タブで入力してください',
      durationMs: 3500,
      openSettings: true,
    });

    const animeEmpty = prepareGeneration(
      makeBaseInput({
        basePrompt: '',
        characterPrompts: [{ id: 'c1', name: 'Char 1', prompt: 'wolf_girl' }],
        generation: { ...DEFAULT_GENERATION, mode: 'anime' },
      }),
    );
    expect(animeEmpty.ok).toBe(false);
    if (!animeEmpty.ok) {
      expect(animeEmpty.blocker).toBe('ベースに ON のタグがありません');
      expect(animeEmpty.openSettings).toBe(false);
    }

    const furryOk = prepareGeneration(
      makeBaseInput({
        basePrompt: '',
        characterPrompts: [{ id: 'c1', name: 'Char 1', prompt: 'wolf_girl', negative: '', center: { x: 0.4, y: 0.6 } }],
        generation: { ...DEFAULT_GENERATION, mode: 'furry' },
      }),
    );
    expect(furryOk.ok).toBe(true);
    if (furryOk.ok) {
      // Explicit empty string negative must be preserved, not replaced by default
      expect(furryOk.input.characters).toEqual([
        { prompt: 'wolf_girl', negative: '', center: { x: 0.4, y: 0.6 } },
      ]);
    }
  });

  it('keeps NovelAI references and inpaintSource mutually exclusive and applies default character negative only when undefined', () => {
    const refRes = prepareGeneration(
      makeBaseInput({
        characterPrompts: [{ id: 'c1', name: 'Char 1', prompt: '1boy' }],
        activeReferences: [sampleRef],
      }),
    );
    expect(refRes.ok).toBe(true);
    if (refRes.ok) {
      expect(refRes.input.characters).toEqual([{ prompt: '1boy', negative: 'default_char_neg' }]);
      expect(refRes.input.references).toEqual([sampleRef]);
      expect(refRes.input.inpaintSource).toBeUndefined();
    }

    const inpaintRes = prepareGeneration(
      makeBaseInput({
        characterPrompts: [{ id: 'c1', name: 'Char 1', prompt: '1boy', center: { x: 0.5, y: 0.5 } }],
        activeReferences: [sampleRef],
        activeInpaint: sampleInpaint,
      }),
    );
    expect(inpaintRes.ok).toBe(true);
    if (inpaintRes.ok) {
      expect(inpaintRes.input.references).toBeUndefined();
      expect(inpaintRes.input.inpaintSource).toEqual({
        sourceBlob: sampleInpaint.sourceBlob,
        maskHistory: sampleInpaint.maskHistory,
        width: sampleInpaint.width,
        height: sampleInpaint.height,
        strength: sampleInpaint.strength,
        addOriginalImage: sampleInpaint.addOriginalImage,
      });
    }
  });
});

describe('useGenerationControls', () => {
  let root: Root;

  beforeEach(() => {
    root = createRoot(document.createElement('div'));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('gates generate calls on generating, shortcutsDisabled, and blocker state', async () => {
    const generate = vi.fn(async () => {});
    const show = vi.fn();
    const onOpenSettings = vi.fn();
    let controls!: ReturnType<typeof useGenerationControls>;

    function Harness(props: {
      generating?: boolean;
      shortcutsDisabled?: boolean;
      token: string | null;
      basePrompt: string;
    }) {
      const generator: Generator = {
        generating: props.generating ?? false,
        error: null,
        generate,
        cancel: vi.fn(),
        dismissError: vi.fn(),
      };
      controls = useGenerationControls({
        generator,
        token: props.token,
        basePrompt: props.basePrompt,
        characterPrompts: [],
        negativePrompt: '',
        settings: DEFAULT_SETTINGS,
        generation: DEFAULT_GENERATION,
        show,
        onOpenSettings,
        shortcutsDisabled: props.shortcutsDisabled,
      });
      return null;
    }

    // Missing token -> 0 calls, opens settings
    await act(async () => root.render(<Harness token={null} basePrompt="1girl" />));
    expect(controls.blocker).toBe('トークンが未設定です');
    controls.startGenerate();
    expect(generate).toHaveBeenCalledTimes(0);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    // Missing prompt -> 0 calls, does NOT open settings
    onOpenSettings.mockClear();
    await act(async () => root.render(<Harness token="pst-ok" basePrompt="" />));
    expect(controls.blocker).toBe('ベースに ON のタグがありません');
    controls.startGenerate();
    expect(generate).toHaveBeenCalledTimes(0);
    expect(onOpenSettings).toHaveBeenCalledTimes(0);

    // Generating -> 0 calls
    await act(async () => root.render(<Harness generating token="pst-ok" basePrompt="1girl" />));
    controls.startGenerate();
    expect(generate).toHaveBeenCalledTimes(0);

    // Shortcuts disabled -> 0 calls
    await act(async () => root.render(<Harness shortcutsDisabled token="pst-ok" basePrompt="1girl" />));
    controls.startGenerate();
    expect(generate).toHaveBeenCalledTimes(0);

    // Valid -> 1 call
    await act(async () => root.render(<Harness token="pst-ok" basePrompt="1girl" />));
    expect(controls.blocker).toBeNull();
    controls.startGenerate();
    expect(generate).toHaveBeenCalledTimes(1);
  });
});

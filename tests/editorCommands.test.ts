import { describe, expect, it } from 'vitest';
import {
  generationPatchFromImport,
  planPresetLoad,
  planPromptImportApply,
  type EditorSnapshot,
} from '../src/lib/editorCommands';
import { DEFAULT_GENERATION } from '../src/lib/generation';
import { createPreset } from '../src/lib/presets';
import type { PromptImport } from '../src/lib/promptImportShared';
import { emptyWorkspace, normalizeWorkspace } from '../src/lib/workspace';

function baseSnapshot(): EditorSnapshot {
  return {
    workspace: normalizeWorkspace({
      base: { quality: [{ tag: 'alpha', enabled: false, weight: 1.2 }] },
      characters: [{ id: 'c1', name: 'Alice', enabled: true, center: { x: 0.2, y: 0.8 }, tags: { outfit: [{ tag: 'hat', enabled: true, weight: 1.1 }] } }],
      negative: [{ tag: 'keep-neg', enabled: true, weight: 1 }],
    }),
    activeId: 'preset-a',
    generation: { ...DEFAULT_GENERATION, mode: 'anime', steps: 19, seed: 11 },
    characterNegativePrompt: 'blurry',
  };
}

describe('editorCommands', () => {
  it('plans preset load with only changed extras and preserves negative for legacy presets', () => {
    const current = baseSnapshot();
    const legacy = createPreset('旧', normalizeWorkspace({
      base: { quality: [{ tag: 'beta', enabled: true, weight: 1.4 }] },
      negative: [],
    }));
    delete legacy.workspace.negative;

    const plan = planPresetLoad(current, legacy);
    expect(plan.activeId).toBe(legacy.id);
    expect(plan.workspace.negative.map((t) => t.tag)).toEqual(['keep-neg']);
    expect(plan.extras).toBeUndefined();
  });

  it('plans preset load with only diffed generation settings and character negative', () => {
    const current = baseSnapshot();
    const next = createPreset('B', emptyWorkspace(), {
      generation: { ...DEFAULT_GENERATION, mode: 'furry', steps: 19 },
      characterNegativePrompt: 'lowres',
    });

    const plan = planPresetLoad(current, next);
    expect(plan.activeId).toBe(next.id);
    expect(plan.extras).toEqual({
      generation: { mode: 'furry' },
      characterNegativePrompt: 'lowres',
    });
  });

  it('computes generationPatchFromImport with only changed keys', () => {
    const current = { ...DEFAULT_GENERATION, mode: 'anime' as const, steps: 28, seed: 11 };
    expect(generationPatchFromImport(current, { steps: 28, seed: 42 })).toEqual({ seed: 42 });
    expect(generationPatchFromImport(current, { steps: 28, seed: 11 })).toEqual({});
  });

  it('plans prompt import apply with activeId null and respects applyGeneration flag', () => {
    const current = baseSnapshot();
    const imported: PromptImport = {
      base: { ...emptyWorkspace().base, pose: [{ id: 'p1', tag: 'standing', enabled: true, weight: 1 }] },
      furDataset: 'fur dataset',
      characters: [],
      negative: undefined,
      characterNegative: 'imported-neg',
      generation: { values: { mode: 'furry', steps: 28 }, labels: [], skipped: [] },
      notes: [],
    };

    const withoutGen = planPromptImportApply(current, imported, false);
    expect(withoutGen.activeId).toBeNull();
    expect(withoutGen.workspace.negative.map((t) => t.tag)).toEqual(['keep-neg']);
    expect(withoutGen.workspace.base.quality.map((t) => t.tag)).toEqual(['fur dataset']);
    expect(withoutGen.extras).toEqual({ characterNegativePrompt: 'imported-neg' });

    const withGen = planPromptImportApply(current, imported, true);
    expect(withGen.activeId).toBeNull();
    expect(withGen.workspace.base.quality).toEqual([]);
    expect(withGen.extras).toEqual({
      characterNegativePrompt: 'imported-neg',
      generation: { mode: 'furry', steps: 28 },
    });
  });
});

import { describe, expect, it } from 'vitest';
import { parseBackup, toBackupJSON } from '../src/lib/backup';
import { planPresetLoad, planPromptImportApply } from '../src/lib/editorCommands';
import { promptImportFromGeneratedImage } from '../src/lib/promptImport';
import {
  DEFAULT_GENERATION,
  adjustCustomHeight,
  adjustCustomWidth,
  normalizeGeneration,
  normalizeSteps,
  resolveSize,
  sizeChangePatch,
  sizeLabel,
} from '../src/lib/generation';
import {
  createPreset,
  normalizePresets,
  presetGenerationOf,
  presetGenerationSummary,
  samePreset,
} from '../src/lib/presets';
import { DEFAULT_SD_SERVER_URL } from '../src/lib/sdServer';
import { DEFAULT_SETTINGS, isDefaultSettings, normalizeSettings } from '../src/lib/settings';
import { emptyWorkspace } from '../src/lib/workspace';

describe('local provider settings normalization and backward compatibility', () => {
  it('defaults legacy settings without provider fields to novelai and default sd-server values', () => {
    const legacy = {
      weightSyntax: 'brace',
      characterNegativePrompt: 'lowres',
      theme: 'dark',
      nsfwCheckEnabled: false,
      nsfwModel: 'InceptionV3',
    };
    const normalized = normalizeSettings(legacy);
    expect(normalized).toEqual({
      weightSyntax: 'brace',
      characterNegativePrompt: 'lowres',
      theme: 'dark',
      nsfwCheckEnabled: false,
      nsfwModel: 'InceptionV3',
      generationProvider: 'novelai',
      sdServerUrl: DEFAULT_SD_SERVER_URL,
      localModel: 'sdxl',
    });
  });

  it('normalizes valid local settings and falls back on invalid values', () => {
    const local = normalizeSettings({
      generationProvider: 'sd-server',
      sdServerUrl: 'http://127.0.0.1:9000',
      localModel: 'anima',
    });
    expect(local.generationProvider).toBe('sd-server');
    expect(local.sdServerUrl).toBe('http://127.0.0.1:9000');
    expect(local.localModel).toBe('anima');
    expect(isDefaultSettings(local)).toBe(false);

    const invalid = normalizeSettings({
      generationProvider: 'unknown',
      sdServerUrl: 12345,
      localModel: 'flux',
    });
    expect(invalid.generationProvider).toBe('novelai');
    expect(invalid.sdServerUrl).toBe(DEFAULT_SD_SERVER_URL);
    expect(invalid.localModel).toBe('sdxl');
    expect(isDefaultSettings(DEFAULT_SETTINGS)).toBe(true);
  });

  it('relaxes size, step, sampler, and scheduler limits for sd-server while keeping NovelAI limits intact', () => {
    const rawLocal = {
      mode: 'anime',
      size: 'custom',
      customWidth: 1536,
      customHeight: 1536,
      steps: 80,
      scale: 5.5,
      sampler: 'dpm++2mv2',
      noiseSchedule: 'ays',
      seed: 42,
      cfgRescale: 0,
      dynamicThresholding: false,
    };

    const localNorm = normalizeGeneration(rawLocal, 'sd-server');
    expect(localNorm.customWidth).toBe(1536);
    expect(localNorm.customHeight).toBe(1536);
    expect(localNorm.steps).toBe(80);
    expect(localNorm.sampler).toBe('dpm++2mv2');
    expect(localNorm.noiseSchedule).toBe('ays');
    expect(resolveSize(localNorm, 'sd-server')).toEqual({ width: 1536, height: 1536 });
    expect(sizeLabel(localNorm, 'sd-server')).toBe('カスタム 1536×1536');
    expect(sizeChangePatch(localNorm, 'custom', 'sd-server')).toEqual({
      size: 'custom',
      customWidth: 1536,
      customHeight: 1536,
    });
    expect(adjustCustomWidth(2048, 1536, 'sd-server')).toEqual({ width: 2048, height: 1536 });
    expect(adjustCustomHeight(1536, 2048, 'sd-server')).toEqual({ width: 1536, height: 2048 });
    expect(normalizeSteps(120, 'sd-server')).toBe(120);
    expect(normalizeSteps(999, 'sd-server')).toBe(150);

    // NovelAI mode still enforces free-tier size cap, 50-step max, and NovelAI sampler/schedule list
    const naiNorm = normalizeGeneration(rawLocal, 'novelai');
    expect(naiNorm.customWidth! * naiNorm.customHeight!).toBeLessThanOrEqual(1024 * 1024);
    expect(naiNorm.steps).toBe(50);
    expect(naiNorm.sampler).toBe(DEFAULT_GENERATION.sampler);
    expect(naiNorm.noiseSchedule).toBe(DEFAULT_GENERATION.noiseSchedule);

    // Known sd-server samplers map back to NovelAI equivalents when switching back
    const mappedBack = normalizeGeneration({ ...DEFAULT_GENERATION, sampler: 'euler' }, 'novelai');
    expect(mappedBack.sampler).toBe('k_euler');
  });

  it('restores legacy backups to novelai and preserves local settings and dimensions in local backups', () => {
    const legacyBackupJson = JSON.stringify({
      app: 'nai-tagdeck',
      kind: 'backup',
      version: 1,
      dictionary: [],
      presets: [],
      workspace: emptyWorkspace(),
      settings: {
        weightSyntax: 'numeric',
        characterNegativePrompt: '',
        theme: 'light',
      },
      generation: {
        ...DEFAULT_GENERATION,
        size: 'custom',
        customWidth: 1536,
        customHeight: 1536,
        steps: 80,
      },
    });
    const parsedLegacy = parseBackup(legacyBackupJson);
    expect(parsedLegacy.ok).toBe(true);
    if (!parsedLegacy.ok) return;
    expect(parsedLegacy.data.settings.generationProvider).toBe('novelai');
    expect(parsedLegacy.data.settings.sdServerUrl).toBe(DEFAULT_SD_SERVER_URL);
    expect(parsedLegacy.data.settings.localModel).toBe('sdxl');
    expect(parsedLegacy.data.generation.customWidth! * parsedLegacy.data.generation.customHeight!).toBeLessThanOrEqual(
      1024 * 1024,
    );
    expect(parsedLegacy.data.generation.steps).toBe(50);

    const localBackupJson = toBackupJSON({
      dictionary: [],
      presets: [],
      workspace: emptyWorkspace(),
      settings: {
        ...DEFAULT_SETTINGS,
        generationProvider: 'sd-server',
        sdServerUrl: 'http://127.0.0.1:9001',
        localModel: 'anima',
      },
      generation: {
        ...DEFAULT_GENERATION,
        size: 'custom',
        customWidth: 1536,
        customHeight: 1024,
        steps: 64,
        sampler: 'dpm++2mv2',
        noiseSchedule: 'ays',
      },
    });
    const parsedLocal = parseBackup(localBackupJson);
    expect(parsedLocal.ok).toBe(true);
    if (!parsedLocal.ok) return;
    expect(parsedLocal.data.settings.generationProvider).toBe('sd-server');
    expect(parsedLocal.data.settings.sdServerUrl).toBe('http://127.0.0.1:9001');
    expect(parsedLocal.data.settings.localModel).toBe('anima');
    expect(parsedLocal.data.generation.customWidth).toBe(1536);
    expect(parsedLocal.data.generation.customHeight).toBe(1024);
    expect(parsedLocal.data.generation.steps).toBe(64);
    expect(parsedLocal.data.generation.sampler).toBe('dpm++2mv2');
    expect(parsedLocal.data.generation.noiseSchedule).toBe('ays');
  });

  it('preserves local generation settings through preset save, normalize, backup, and load', () => {
    const localGen = normalizeGeneration(
      {
        ...DEFAULT_GENERATION,
        size: 'custom',
        customWidth: 1536,
        customHeight: 1536,
        steps: 80,
        scale: 5.5,
        sampler: 'dpm++2mv2',
        noiseSchedule: 'ays',
      },
      'sd-server',
    );
    const ws = emptyWorkspace();

    const preset = createPreset('ローカル高解像度', ws, {
      generation: localGen,
      characterNegativePrompt: '',
      provider: 'sd-server',
    });
    expect(preset.generation).toMatchObject({
      provider: 'sd-server',
      size: 'custom',
      customWidth: 1536,
      customHeight: 1536,
      steps: 80,
      scale: 5.5,
      sampler: 'dpm++2mv2',
      noiseSchedule: 'ays',
    });
    expect(presetGenerationSummary(presetGenerationOf(localGen, 'sd-server'), 'sd-server')).toContain(
      'ローカル · カスタム 1536×1536 · 80 steps',
    );
    expect(samePreset(preset, { workspace: ws, generation: localGen, characterNegativePrompt: '' })).toBe(true);

    // Reloading presets (even with default novelai fallback) preserves saved sd-server settings
    const [reloaded] = normalizePresets([preset]);
    expect(reloaded?.generation).toEqual(preset.generation);

    // Backup round-trip preserves sd-server presets even if active settings are novelai
    const backupJson = toBackupJSON({
      dictionary: [],
      presets: [preset],
      workspace: ws,
      settings: DEFAULT_SETTINGS,
      generation: DEFAULT_GENERATION,
    });
    const parsed = parseBackup(backupJson);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.presets[0]?.generation).toEqual(preset.generation);

    // Loading the preset in sd-server mode reproduces local values without NovelAI clamping
    const localPlan = planPresetLoad(
      { workspace: ws, activeId: null, generation: DEFAULT_GENERATION, characterNegativePrompt: '' },
      reloaded!,
      'sd-server',
    );
    expect(localPlan.extras?.generation).toMatchObject({
      size: 'custom',
      customWidth: 1536,
      customHeight: 1536,
      steps: 80,
      sampler: 'dpm++2mv2',
      noiseSchedule: 'ays',
    });
    expect('provider' in (localPlan.extras?.generation ?? {})).toBe(false);

    // Loading the same preset in novelai mode safely normalizes back to NovelAI limits
    const naiPlan = planPresetLoad(
      { workspace: ws, activeId: null, generation: DEFAULT_GENERATION, characterNegativePrompt: '' },
      reloaded!,
      'novelai',
    );
    expect(naiPlan.extras?.generation?.steps).toBe(50);
    expect(
      (naiPlan.extras?.generation?.customWidth ?? 0) * (naiPlan.extras?.generation?.customHeight ?? 0),
    ).toBeLessThanOrEqual(1024 * 1024);
  });

  it('preserves local generation values when importing from a local history image', () => {
    const historyImage = {
      id: 'img-local-1',
      url: 'blob:local-1',
      blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
      createdAt: Date.now(),
      seed: 12345,
      prompt: 'masterpiece, 1girl',
      negativePrompt: 'lowres',
      characterPrompts: [],
      width: 1536,
      height: 1536,
      pinned: false,
      downloaded: false,
      params: {
        mode: 'anime' as const,
        steps: 80,
        scale: 5.5,
        sampler: 'dpm++2mv2',
        noiseSchedule: 'ays',
        cfgRescale: 0,
        dynamicThresholding: false,
      },
    };

    const importedLocal = promptImportFromGeneratedImage(historyImage, [], 'sd-server');
    expect(importedLocal.generation.values).toMatchObject({
      size: 'custom',
      customWidth: 1536,
      customHeight: 1536,
      steps: 80,
      scale: 5.5,
      sampler: 'dpm++2mv2',
      noiseSchedule: 'ays',
      seed: 12345,
    });
    expect(importedLocal.generation.skipped).toEqual([]);

    const applied = planPromptImportApply(
      { workspace: emptyWorkspace(), activeId: null, generation: DEFAULT_GENERATION, characterNegativePrompt: '' },
      importedLocal,
      true,
      'sd-server',
    );
    expect(applied.extras?.generation).toMatchObject({
      size: 'custom',
      customWidth: 1536,
      customHeight: 1536,
      steps: 80,
      sampler: 'dpm++2mv2',
      noiseSchedule: 'ays',
    });

    // Under NovelAI provider, out-of-range local size/steps/sampler/schedule remain skipped
    const importedNai = promptImportFromGeneratedImage(historyImage, [], 'novelai');
    expect(importedNai.generation.skipped).toEqual(
      expect.arrayContaining(['サイズ', 'ステップ', 'サンプラー', 'ノイズスケジュール']),
    );
  });
});

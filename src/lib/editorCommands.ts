import type { UndoExtras } from '../hooks/useTagUndo';
import { diffGenerationSettings, normalizeGeneration, type GenerationSettings } from './generation';
import { presetLoadExtras, presetToWorkspace, type Preset } from './presets';
import { importedBaseForMode, type PromptImport } from './promptImportShared';
import type { GenerationProviderId, Workspace } from '../types';

/** プリセット読込や PNG 適用の前提になる編集状態。 */
export interface EditorSnapshot {
  workspace: Workspace;
  activeId: string | null;
  generation: GenerationSettings;
  characterNegativePrompt: string;
}

/** 1 回の編集操作（Undo 1 ステップ）で適用する結果。 */
export interface EditorApplyPlan {
  workspace: Workspace;
  activeId: string | null;
  extras: UndoExtras | undefined;
}

/** 適用する生成設定のうち、今の値と違う項目だけを Undo 用に残す。 */
export function generationPatchFromImport(
  current: GenerationSettings,
  values: Partial<GenerationSettings>,
  provider: GenerationProviderId = 'novelai',
): Partial<GenerationSettings> {
  return diffGenerationSettings(current, values, provider)?.after ?? {};
}

/** プリセット読込後の作業状態・選択 ID・変更された設定差分を算出する。 */
export function planPresetLoad(
  current: EditorSnapshot,
  preset: Preset,
  provider: GenerationProviderId = 'novelai',
): EditorApplyPlan {
  return {
    workspace: presetToWorkspace(preset.workspace, current.workspace),
    activeId: preset.id,
    extras: presetLoadExtras(
      preset,
      {
        generation: current.generation,
        characterNegativePrompt: current.characterNegativePrompt,
      },
      provider,
    ),
  };
}

/** PNG / プロンプト適用後の作業状態・選択 ID（解除）・変更された設定差分を算出する。 */
export function planPromptImportApply(
  current: EditorSnapshot,
  result: PromptImport,
  applyGeneration: boolean,
  provider: GenerationProviderId = 'novelai',
): EditorApplyPlan {
  const generationPatch = applyGeneration
    ? generationPatchFromImport(current.generation, result.generation.values, provider)
    : {};
  const generationChanges = Object.keys(generationPatch).length > 0;
  const nextGeneration = applyGeneration
    ? normalizeGeneration({ ...current.generation, ...result.generation.values }, provider)
    : null;
  const nextMode = nextGeneration?.mode ?? current.generation.mode;
  const extras: UndoExtras = {};
  if (
    result.characterNegative !== undefined
    && result.characterNegative !== current.characterNegativePrompt
  ) {
    extras.characterNegativePrompt = result.characterNegative;
  }
  if (generationChanges) extras.generation = generationPatch;
  const hasExtras = extras.characterNegativePrompt !== undefined || extras.generation !== undefined;
  return {
    workspace: {
      base: importedBaseForMode(result, nextMode),
      characters: result.characters,
      negative: result.negative ?? current.workspace.negative,
    },
    activeId: null,
    extras: hasExtras ? extras : undefined,
  };
}

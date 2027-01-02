import { useCallback } from 'react';
import {
  planPresetLoad,
  planPromptImportApply,
  type EditorApplyPlan,
  type EditorSnapshot,
} from '../lib/editorCommands';
import type { Preset } from '../lib/presets';
import type { PromptImport } from '../lib/promptImportShared';
import type { WorkspaceAction } from '../lib/workspace';
import type { GenerationProviderId } from '../types';
import type { UndoExtras } from './useTagUndo';

interface Options {
  dispatch: (action: WorkspaceAction, extras?: UndoExtras) => void;
  setActiveId: (id: string | null) => void;
  provider?: GenerationProviderId;
}

export interface EditorCommands {
  applyPresetLoad: (preset: Preset, current: EditorSnapshot) => EditorApplyPlan;
  applyPromptImport: (result: PromptImport, applyGeneration: boolean, current: EditorSnapshot) => EditorApplyPlan;
}

/**
 * プリセット読込と PNG プロンプト適用の編集操作を集約する。
 * Undo 用の別履歴は持たず、元の activeId が履歴に入る順序で
 * 追跡対象の dispatch と選択変更を 1 回ずつ呼ぶ。
 */
export function useEditorCommands({ dispatch, setActiveId, provider = 'novelai' }: Options): EditorCommands {
  const commitPlan = useCallback((plan: EditorApplyPlan) => {
    dispatch({ type: 'replace', workspace: plan.workspace }, plan.extras);
    setActiveId(plan.activeId);
  }, [dispatch, setActiveId]);

  const applyPresetLoad = useCallback((preset: Preset, current: EditorSnapshot) => {
    const plan = planPresetLoad(current, preset, provider);
    commitPlan(plan);
    return plan;
  }, [commitPlan, provider]);

  const applyPromptImport = useCallback((
    result: PromptImport,
    applyGeneration: boolean,
    current: EditorSnapshot,
  ) => {
    const plan = planPromptImportApply(current, result, applyGeneration, provider);
    commitPlan(plan);
    return plan;
  }, [commitPlan, provider]);

  return { applyPresetLoad, applyPromptImport };
}

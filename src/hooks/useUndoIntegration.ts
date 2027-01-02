import { useCallback, useMemo, type Dispatch, type RefObject } from 'react';
import type { GenerationSettings } from '../lib/generation';
import type { WorkspaceAction } from '../lib/workspace';
import type { Settings, Workspace } from '../types';
import { useTagUndo, type UndoExtrasSync } from './useTagUndo';

export interface UseUndoIntegrationArgs {
  workspace: Workspace;
  rawDispatch: Dispatch<WorkspaceAction>;
  settingsRef: RefObject<Settings>;
  generationRef: RefObject<GenerationSettings>;
  updateSettings: (patch: Partial<Settings>) => void;
  updateGeneration: (patch: Partial<GenerationSettings>) => void;
  activeId: string | null;
  setActiveId: (id: string | null) => void;
  disabled: boolean;
}

export function useUndoIntegration({
  workspace,
  rawDispatch,
  settingsRef,
  generationRef,
  updateSettings,
  updateGeneration,
  activeId,
  setActiveId,
  disabled,
}: UseUndoIntegrationArgs) {
  const extrasSync = useMemo<UndoExtrasSync>(
    () => ({
      capture: () => ({
        characterNegativePrompt: settingsRef.current.characterNegativePrompt,
        generation: { ...generationRef.current },
        provider: settingsRef.current.generationProvider,
      }),
      restore: (extras) => {
        if (extras.characterNegativePrompt !== undefined) {
          updateSettings({ characterNegativePrompt: extras.characterNegativePrompt });
        }
        if (extras.generation) updateGeneration(extras.generation);
      },
    }),
    [generationRef, settingsRef, updateGeneration, updateSettings],
  );

  const tagUndo = useTagUndo(
    workspace,
    rawDispatch,
    { activeId, setActiveId },
    extrasSync,
    disabled,
  );
  const dispatch = tagUndo.dispatch;

  // 辞書・プリセット・設定と同時に置き換える経路。履歴は描画を待たずに捨てる。
  // 描画前の Ctrl+Z が、読み込み前の作業状態だけを戻すのを防ぐ。
  const replaceWithoutHistory = useCallback(
    (action: WorkspaceAction) => {
      tagUndo.discardHistory();
      rawDispatch(action);
    },
    [rawDispatch, tagUndo.discardHistory],
  );

  return {
    tagUndo,
    dispatch,
    replaceWithoutHistory,
  };
}

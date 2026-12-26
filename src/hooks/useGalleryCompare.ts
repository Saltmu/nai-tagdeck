import { useCallback, useEffect, useReducer } from 'react';
import type { GeneratedImage } from './useImages';

export interface GalleryCompareState {
  compareMode: boolean;
  selectedIds: string[];
  comparePair: [string, string] | null;
}

export const INITIAL_COMPARE_STATE: GalleryCompareState = {
  compareMode: false,
  selectedIds: [],
  comparePair: null,
};

export type GalleryCompareAction =
  | { type: 'toggleMode' }
  | { type: 'toggleSelect'; imageId: string }
  | { type: 'openCompare' }
  | { type: 'clearSelection' }
  | { type: 'swapPair' }
  | { type: 'closeCompare' }
  | { type: 'syncImages'; imageIds: readonly string[] };

export function galleryCompareReducer(
  state: GalleryCompareState,
  action: GalleryCompareAction,
): GalleryCompareState {
  switch (action.type) {
    case 'toggleMode':
      if (state.compareMode) {
        return INITIAL_COMPARE_STATE;
      }
      return {
        ...state,
        compareMode: true,
      };
    case 'toggleSelect': {
      const { imageId } = action;
      if (state.selectedIds.includes(imageId)) {
        const nextSelected = state.selectedIds.filter((sid) => sid !== imageId);
        const nextPair = state.comparePair?.includes(imageId) ? null : state.comparePair;
        return {
          ...state,
          selectedIds: nextSelected,
          comparePair: nextPair,
        };
      }
      if (state.selectedIds.length >= 2) return state;
      const nextSelected = [...state.selectedIds, imageId];
      return {
        ...state,
        selectedIds: nextSelected,
        comparePair: nextSelected.length === 2 ? [nextSelected[0]!, nextSelected[1]!] : state.comparePair,
      };
    }
    case 'openCompare':
      if (state.selectedIds.length !== 2) return state;
      return {
        ...state,
        comparePair: [state.selectedIds[0]!, state.selectedIds[1]!],
      };
    case 'clearSelection':
      if (state.selectedIds.length === 0 && state.comparePair === null) return state;
      return {
        ...state,
        selectedIds: [],
        comparePair: null,
      };
    case 'swapPair':
      if (!state.comparePair) return state;
      return {
        ...state,
        comparePair: [state.comparePair[1], state.comparePair[0]],
      };
    case 'closeCompare':
      return INITIAL_COMPARE_STATE;
    case 'syncImages': {
      const idSet = new Set(action.imageIds);
      const nextMode = action.imageIds.length < 2 ? false : state.compareMode;
      const nextSelected = nextMode ? state.selectedIds.filter((sid) => idSet.has(sid)) : [];
      const nextPair =
        nextMode && state.comparePair && idSet.has(state.comparePair[0]) && idSet.has(state.comparePair[1])
          ? state.comparePair
          : null;
      if (
        nextMode === state.compareMode &&
        nextSelected.length === state.selectedIds.length &&
        nextPair === state.comparePair
      ) {
        return state;
      }
      return {
        compareMode: nextMode,
        selectedIds: nextSelected,
        comparePair: nextPair,
      };
    }
  }
}

export function useGalleryCompare(images: readonly GeneratedImage[]) {
  const [state, dispatch] = useReducer(galleryCompareReducer, INITIAL_COMPARE_STATE);

  useEffect(() => {
    dispatch({ type: 'syncImages', imageIds: images.map((img) => img.id) });
  }, [images]);

  const toggleCompareMode = useCallback(() => {
    dispatch({ type: 'toggleMode' });
  }, []);

  const toggleSelectForCompare = useCallback((imageId: string) => {
    dispatch({ type: 'toggleSelect', imageId });
  }, []);

  const openCompare = useCallback(() => {
    dispatch({ type: 'openCompare' });
  }, []);

  const clearSelection = useCallback(() => {
    dispatch({ type: 'clearSelection' });
  }, []);

  const swapComparePair = useCallback(() => {
    dispatch({ type: 'swapPair' });
  }, []);

  const closeCompare = useCallback(() => {
    dispatch({ type: 'closeCompare' });
  }, []);

  const compareImageA = state.comparePair ? images.find((img) => img.id === state.comparePair![0]) ?? null : null;
  const compareImageB = state.comparePair ? images.find((img) => img.id === state.comparePair![1]) ?? null : null;

  return {
    compareMode: state.compareMode,
    selectedIds: state.selectedIds,
    comparePair: state.comparePair,
    compareImageA,
    compareImageB,
    toggleCompareMode,
    toggleSelectForCompare,
    openCompare,
    clearSelection,
    swapComparePair,
    closeCompare,
  };
}

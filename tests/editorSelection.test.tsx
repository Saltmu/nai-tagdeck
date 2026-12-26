// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { useEditorSelection, type EditorSelectionOptions, type EditorSelectionState } from '../src/hooks/useEditorSelection';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
let selection: ReturnType<typeof useEditorSelection>;
function Harness({ ids, loaded, options }: { ids: string[]; loaded: boolean; options?: EditorSelectionOptions }) {
  selection = useEditorSelection(ids, loaded, options);
  return null;
}
const render = async (ids: string[], loaded = true, options?: EditorSelectionOptions) => {
  await act(async () => root.render(<StrictMode><Harness ids={ids} loaded={loaded} options={options} /></StrictMode>));
};
beforeEach(() => { localStorage.clear(); root = createRoot(document.createElement('div')); });
afterEach(async () => { await act(async () => root.unmount()); });

it('restores the saved selection after asynchronous loading', async () => {
  localStorage.setItem('nai-tagdeck:editor-tab', 'a');
  await render([], false);
  await render(['a', 'b']);
  expect(selection.selected).toBe('a');
});
it('selects a newly added character and persists it', async () => {
  await render(['a']);
  await render(['a', 'b']);
  expect(selection.selected).toBe('b');
  expect(localStorage.getItem('nai-tagdeck:editor-tab')).toBe('b');
});
it('selects a character inserted between existing ones', async () => {
  await render(['a', 'b', 'c']);
  await act(async () => selection.select('a'));
  await render(['a', 'b', 'new', 'c']);
  expect(selection.selected).toBe('new');
  expect(localStorage.getItem('nai-tagdeck:editor-tab')).toBe('new');
});
it('returns to the nearest surviving left tab after multiple deletions', async () => {
  await render(['a', 'b', 'c']);
  await act(async () => selection.select('c'));
  await render(['a']);
  expect(selection.selected).toBe('a');
  await render([]);
  expect(selection.selected).toBe('base');
});
it('corrects selection when a preset replaces characters with the same count', async () => {
  await render(['a', 'b']);
  await act(async () => selection.select('b'));
  await render(['x', 'y']);
  expect(selection.selected).toBe('base');
  expect(localStorage.getItem('nai-tagdeck:editor-tab')).toBe('base');
});
it('keeps the selected character when reordered or updated', async () => {
  await render(['a', 'b']);
  await act(async () => selection.select('a'));
  await render(['b', 'a']);
  expect(selection.selected).toBe('a');
});
it('corrects an invalid saved character even when the workspace is empty', async () => {
  localStorage.setItem('nai-tagdeck:editor-tab', 'deleted');
  await render([]);
  expect(selection.selected).toBe('base');
});
it('keeps the negative tab selected when characters change', async () => {
  await render(['a']);
  await act(async () => selection.select('negative'));
  await render([]);
  expect(selection.selected).toBe('negative');
});
it('does not read or write localStorage when persist is false', async () => {
  localStorage.setItem('nai-tagdeck:editor-tab', 'saved-live-char');
  await render([], true, { persist: false });
  expect(selection.selected).toBe('base');
  await render(['tut-1'], true, { persist: false });
  expect(selection.selected).toBe('tut-1');
  await act(async () => selection.select('negative'));
  expect(selection.selected).toBe('negative');
  await render([], true, { persist: false });
  expect(selection.selected).toBe('negative');
  expect(localStorage.getItem('nai-tagdeck:editor-tab')).toBe('saved-live-char');
});
it('restores selection and previousIds from sessionState across remounts', async () => {
  const sessionState: EditorSelectionState = { previousIds: null };
  await render(['a', 'b'], true, { persist: true, sessionState });
  await act(async () => selection.select('b'));
  await act(async () => root.unmount());

  // Remount with the same sessionState (e.g., returning from tutorial)
  localStorage.removeItem('nai-tagdeck:editor-tab');
  root = createRoot(document.createElement('div'));
  await render(['a', 'b'], true, { persist: true, sessionState });
  expect(selection.selected).toBe('b');
  expect(localStorage.getItem('nai-tagdeck:editor-tab')).toBeNull();
  // Deletion correction still works after remount
  await render(['a'], true, { persist: true, sessionState });
  expect(selection.selected).toBe('a');
  expect(localStorage.getItem('nai-tagdeck:editor-tab')).toBe('a');
});

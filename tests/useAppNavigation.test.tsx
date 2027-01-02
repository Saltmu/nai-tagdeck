// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAppNavigation } from '../src/hooks/useAppNavigation';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe('useAppNavigation', () => {
  let root: Root;

  beforeEach(() => {
    root = createRoot(document.createElement('div'));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('tracks last workbench tab across settings and dictionary transitions', async () => {
    let nav!: ReturnType<typeof useAppNavigation>;

    function Harness() {
      nav = useAppNavigation();
      return null;
    }

    await act(async () => root.render(<Harness />));
    expect(nav.tab).toBe('editor');
    expect(nav.disclaimerScrollPending).toBe(false);
    expect(nav.dockCollapse).toBe(0);
    expect(nav.dockOpenTab).toEqual({ tab: 'prompt', seq: 0 });
    const initialSelectTab = nav.selectTab;

    await act(async () => nav.selectTab('generate'));
    expect(nav.tab).toBe('generate');
    expect(nav.selectTab).toBe(initialSelectTab);

    await act(async () => nav.openSettings());
    expect(nav.tab).toBe('settings');

    await act(async () => nav.openDictionary());
    expect(nav.tab).toBe('dictionary');

    // Return to settings then toggle closes back to generate (last workbench tab)
    await act(async () => nav.openSettings());
    await act(async () => nav.toggleSettings());
    expect(nav.tab).toBe('generate');
  });

  it('manages reference tab signal, dock collapse counter, and disclaimer scroll flag independently', async () => {
    let nav!: ReturnType<typeof useAppNavigation>;

    function Harness() {
      nav = useAppNavigation();
      return null;
    }

    await act(async () => root.render(<Harness />));

    // From editor: keeps editor tab, increments seq
    await act(async () => nav.openReferenceTab());
    expect(nav.tab).toBe('editor');
    expect(nav.dockOpenTab).toEqual({ tab: 'reference', seq: 1 });
    expect(nav.dockCollapse).toBe(0);

    // From settings: moves to generate and increments seq
    await act(async () => nav.openSettings());
    await act(async () => nav.openReferenceTab());
    expect(nav.tab).toBe('generate');
    expect(nav.dockOpenTab).toEqual({ tab: 'reference', seq: 2 });

    // From dictionary: moves to generate and increments seq
    await act(async () => nav.openDictionary());
    await act(async () => nav.openReferenceTab());
    expect(nav.tab).toBe('generate');
    expect(nav.dockOpenTab).toEqual({ tab: 'reference', seq: 3 });

    // Collapse dock counter is independent of dockOpenTab.seq
    await act(async () => nav.collapseDock());
    expect(nav.dockCollapse).toBe(1);
    expect(nav.dockOpenTab.seq).toBe(3);

    // Disclaimer scroll flag is set and consumed cleanly
    await act(async () => nav.openDisclaimer());
    expect(nav.tab).toBe('settings');
    expect(nav.disclaimerScrollPending).toBe(true);
    await act(async () => nav.consumeDisclaimerScroll());
    expect(nav.disclaimerScrollPending).toBe(false);
  });
});

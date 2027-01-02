import { useCallback, useRef, useState } from 'react';
import type { DockTabSignal } from '../components/GenerateDock';

export type AppTab = 'editor' | 'generate' | 'dictionary' | 'settings';

export function useAppNavigation() {
  const [tab, setTab] = useState<AppTab>('editor');
  const [disclaimerScrollPending, setDisclaimerScrollPending] = useState(false);
  const lastWorkbenchTabRef = useRef<'editor' | 'generate'>('editor');
  const [dockCollapse, setDockCollapse] = useState(0);
  const [dockOpenTab, setDockOpenTab] = useState<DockTabSignal>({ tab: 'prompt', seq: 0 });

  const selectTab = useCallback((next: AppTab) => {
    if (next === 'editor' || next === 'generate') {
      lastWorkbenchTabRef.current = next;
    }
    setTab(next);
  }, []);

  const openEditor = useCallback(() => selectTab('editor'), [selectTab]);
  const openSettings = useCallback(() => setTab('settings'), []);
  const toggleSettings = useCallback(() => {
    setTab((current) => (current === 'settings' ? lastWorkbenchTabRef.current : 'settings'));
  }, []);
  const openDictionary = useCallback(() => setTab('dictionary'), []);
  const openDisclaimer = useCallback(() => {
    setTab('settings');
    setDisclaimerScrollPending(true);
  }, []);
  const consumeDisclaimerScroll = useCallback(() => setDisclaimerScrollPending(false), []);
  const openReferenceTab = useCallback(() => {
    setTab((current) => (current === 'editor' || current === 'generate' ? current : 'generate'));
    setDockOpenTab((prev) => ({ tab: 'reference', seq: prev.seq + 1 }));
  }, []);
  const collapseDock = useCallback(() => {
    setDockCollapse((n) => n + 1);
  }, []);

  return {
    tab,
    disclaimerScrollPending,
    dockCollapse,
    dockOpenTab,
    selectTab,
    openEditor,
    openSettings,
    toggleSettings,
    openDictionary,
    openDisclaimer,
    consumeDisclaimerScroll,
    openReferenceTab,
    collapseDock,
  };
}

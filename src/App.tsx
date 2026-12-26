import { lazy, Suspense, type MouseEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnlasBalance } from './components/AnlasBalance';
import { AppErrorBanners } from './components/AppErrorBanners';
import { Editor } from './components/Editor';
import { GeneratePanel } from './components/GeneratePanel';
import { PromptPreview } from './components/PromptPreview';
import { Gallery } from './components/Gallery';
import { GenerateDock, type DockTabSignal } from './components/GenerateDock';
import { GenerateBar } from './components/GenerateBar';
import { ReferencePanel } from './components/ReferencePanel';
import { SeedLock } from './components/SeedLock';
import { LatestPreview } from './components/LatestPreview';
import { ChunkErrorBoundary } from './components/ChunkErrorBoundary';
import { TutorialOverlayError, TutorialOverlayLoading } from './components/TutorialOverlayFallback';
import { useDictionary } from './hooks/useDictionary';
import { useHeaderHeight } from './hooks/useHeaderHeight';
import { useWorkbenchSplit, MAX_GENERATE_RATIO, MIN_GENERATE_RATIO } from './hooks/useWorkbenchSplit';
import { useWindowScrollMemory } from './hooks/useWindowScrollMemory';
import { useGenerationSettings, useSettings, useWorkspace } from './hooks/useWorkspace';
import { Toast, type ToastHandle } from './components/Toast';
import { useToken } from './hooks/useToken';
import { useAnlas } from './hooks/useAnlas';
import { useTagUndo, type UndoExtrasSync } from './hooks/useTagUndo';
import { useImages, type GeneratedImage } from './hooks/useImages';
import { useGenerator } from './hooks/useGenerator';
import { useInpaintSession } from './hooks/useInpaintSession';
import { useReferenceImage } from './hooks/useReferenceImage';
import { usePresets } from './hooks/usePresets';
import { useBackupTransfer } from './hooks/useBackupTransfer';
import { useGenerationControls } from './hooks/useGenerationControls';
import { useLatestImageNotice } from './hooks/useLatestImageNotice';
import { useFirstRun } from './hooks/useFirstRun';
import { useTutorialOverlay } from './hooks/useTutorialOverlay';
import type { TutorialSceneId } from './lib/tutorialLinks';
import { usePromptImportApply } from './hooks/usePromptImportApply';
import { useDialogs } from './components/Dialogs';
import { isEmptyWorkspace } from './lib/presets';
import { isDefaultSettings } from './lib/settings';
import { isDefaultGeneration, resolveSize } from './lib/generation';
import { buildCategoryPrompt, buildCharacterPrompts, buildPrompt } from './lib/prompt';
import { SwUpdateNotice } from './components/SwUpdateNotice';
import { TabSyncNotice } from './components/TabSyncNotice';
import { useTabSync } from './hooks/useTabSync';
import { BrandIcon, BrandWordmark, EditIcon, SettingsIcon, SparkleIcon } from './components/icons';
import { copyText } from './lib/browser';
import { applyTheme } from './lib/theme';
import type { WorkspaceAction } from './lib/workspace';
import type { NsfwModelId, ThemePreference, WeightSyntax } from './types';

// 初期表示に不要なサブ画面・モーダルは、タブやダイアログを開くときだけ読む。
const DictionaryView = lazy(() => import('./components/DictionaryView').then((m) => ({ default: m.DictionaryView })));
const SettingsView = lazy(() => import('./components/SettingsView').then((m) => ({ default: m.SettingsView })));
const PromptImportDialog = lazy(() => import('./components/PromptImportDialog').then((m) => ({ default: m.PromptImportDialog })));
const InpaintDialog = lazy(() => import('./components/InpaintDialog').then((m) => ({ default: m.InpaintDialog })));
const TutorialOverlay = lazy(() => import('./components/TutorialOverlay').then((m) => ({ default: m.TutorialOverlay })));

function ScreenLoadingFallback() {
  return (
    <section className="card" role="status" aria-busy="true">
      <p>画面を読み込んでいます…</p>
    </section>
  );
}

type Tab = 'editor' | 'generate' | 'dictionary' | 'settings';

const noop = () => {};
const noopAsync = async () => {};
const TUTORIAL_DISABLED_HISTORY = {
  canUndo: false,
  canRedo: false,
  undo: noop,
  redo: noop,
  status: '',
};

const PRIMARY_TABS: Array<{ key: 'editor' | 'generate'; label: string; icon: ReactNode }> = [
  { key: 'editor', label: '編集', icon: <EditIcon /> },
  { key: 'generate', label: '画像', icon: <SparkleIcon /> },
];

export default function App({ onResetAll }: { onResetAll: () => void }) {
  const dialogs = useDialogs();
  const token = useToken();
  // Anlas 残高は表示用のメモリキャッシュ。トークン保存時と生成完了時に取得し直す。
  const anlas = useAnlas(token.token);
  const allLoadedRef = useRef(false);
  const discardHistoryRef = useRef<() => void>(() => {});
  const captureLocalRef = useRef<() => {
    dictionary: ReturnType<typeof useDictionary>['entries'];
    kv: {
      workspace: unknown;
      settings: unknown;
      generation: unknown;
      presets: unknown;
      activePreset: unknown;
    };
  }>(() => ({
    dictionary: [],
    kv: { workspace: undefined, settings: undefined, generation: undefined, presets: [], activePreset: null },
  }));
  const tabSync = useTabSync({
    confirmOverwrite: () =>
      dialogs.confirm('別のタブでの変更を上書きし、このタブの内容を保存しますか？', { okLabel: '上書きして保存' }),
    isReadyToSave: () => allLoadedRef.current,
    captureLocal: () => captureLocalRef.current(),
    onBeforeReloadApply: () => discardHistoryRef.current(),
    resyncToken: () => token.resync?.(),
  });
  const dictionary = useDictionary(tabSync.bridge);
  const { workspace, dispatch: rawDispatch, loaded, migrationHeld, persistence } = useWorkspace(tabSync.bridge);
  const [settings, updateSettings, settingsPersistence] = useSettings(loaded && !migrationHeld, tabSync.bridge);
  const [generation, updateGeneration, generationPersistence] = useGenerationSettings(tabSync.bridge);
  // 設定の読み込みが終わってからテーマを反映する。読み込み前に既定値で上書きすると、
  // theme-init.js が設定した data-theme がちらついて消えてしまう。
  // バックアップ復元・他タブ同期で settings.theme が変わったときもここで追従する。
  useEffect(() => {
    if (!settingsPersistence.loaded) return;
    return applyTheme(settings.theme);
  }, [settings.theme, settingsPersistence.loaded]);
  // 読み込み成功だけを見る。書き込み失敗の error では、今の値をプリセットへ保存できなくしない。
  const settingsReady = generationPersistence.loaded && settingsPersistence.loaded;
  const presets = usePresets(tabSync.bridge);
  const toastRef = useRef<ToastHandle>(null);
  const show = useCallback((message: string, durationMs?: number) => {
    toastRef.current?.show(message, durationMs);
  }, []);
  const onEvict = useCallback(
    (count: number) => show(`履歴上限のため、古い画像 ${count}枚を削除しました`, 6000),
    [show],
  );
  const imageStore = useImages({ onEvict });
  const referenceImage = useReferenceImage();
  const inpaint = useInpaintSession();
  const generator = useGenerator(imageStore.add, () => anlas.refresh());
  const [tab, setTab] = useState<Tab>('editor');
  const [disclaimerScrollPending, setDisclaimerScrollPending] = useState(false);
  const lastWorkbenchTabRef = useRef<'editor' | 'generate'>('editor');
  const selectTab = useCallback((next: Tab) => {
    if (next === 'editor' || next === 'generate') {
      lastWorkbenchTabRef.current = next;
    }
    setTab(next);
  }, []);
  const tutorialOverlay = useTutorialOverlay(selectTab);
  // ?tutorial=1 で直接オーバーレイ起動できる。初回レンダーから effect 実行前までの間も
  // 初回案内や本番生成ショートカットが先に走らないよう pending 状態を保持する。
  const hasTutorialParamRef = useRef<boolean | null>(null);
  if (hasTutorialParamRef.current === null) {
    hasTutorialParamRef.current = typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('tutorial') === '1';
  }
  const tutorialAutoStartedRef = useRef(false);
  const tutorialPendingAutoStart = hasTutorialParamRef.current && !tutorialAutoStartedRef.current;
  const startTutorialOverlay = tutorialOverlay.start;
  useEffect(() => {
    if (tutorialAutoStartedRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('tutorial') === '1') {
      tutorialAutoStartedRef.current = true;
      const scene = (params.get('scene') ?? undefined) as TutorialSceneId | undefined;
      startTutorialOverlay({ scene });
    }
  }, [startTutorialOverlay]);
  useWindowScrollMemory(tab);
  const workbenchRef = useRef<HTMLDivElement>(null);
  const split = useWorkbenchSplit(workbenchRef);
  // 広い画面では、画像エリアをクリックしたらドックを閉じる（バーは初期表示と同じ形で残る）
  const [dockCollapse, setDockCollapse] = useState(0);
  const [dockOpenTab, setDockOpenTab] = useState<DockTabSignal>({ tab: 'prompt', seq: 0 });
  const hideDockOnImageClick = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest('.generate-console, .dock, .generate-bar, .viewer, .inpaint-dialog, .thumb-menu-wrap')) return;
    if (window.matchMedia?.('(min-width: 1100px)').matches) setDockCollapse((n) => n + 1);
  };
  const settingsRef = useRef(settings);
  const generationRef = useRef(generation);
  const workspaceRef = useRef(workspace);
  const presetsRef = useRef(presets);
  const entriesRef = useRef(dictionary.entries);
  settingsRef.current = settings;
  generationRef.current = generation;
  workspaceRef.current = workspace;
  presetsRef.current = presets;
  entriesRef.current = dictionary.entries;
  const storesLoaded =
    dictionary.loaded &&
    [persistence, settingsPersistence, generationPersistence, ...presets.persistence].every((state) => state.loaded);
  allLoadedRef.current = storesLoaded;
  captureLocalRef.current = () => ({
    dictionary: entriesRef.current,
    kv: {
      workspace: workspaceRef.current,
      settings: settingsRef.current,
      generation: generationRef.current,
      presets: presetsRef.current.presets,
      activePreset: presetsRef.current.activeId,
    },
  });
  const extrasSync = useMemo<UndoExtrasSync>(() => ({
    capture: () => ({
      characterNegativePrompt: settingsRef.current.characterNegativePrompt,
      generation: { ...generationRef.current },
    }),
    restore: (extras) => {
      if (extras.characterNegativePrompt !== undefined) {
        updateSettings({ characterNegativePrompt: extras.characterNegativePrompt });
      }
      if (extras.generation) updateGeneration(extras.generation);
    },
  }), [updateGeneration, updateSettings]);
  const tagUndo = useTagUndo(workspace, rawDispatch, {
    activeId: presets.activeId,
    setActiveId: presets.setActiveId,
  }, extrasSync, tabSync.busy || tutorialOverlay.active);
  discardHistoryRef.current = tagUndo.discardHistory;
  const dispatch = tagUndo.dispatch;
  // 辞書・プリセット・設定と同時に置き換える経路。履歴は描画を待たずに捨てる。
  // 描画前の Ctrl+Z が、読み込み前の作業状態だけを戻すのを防ぐ。
  const replaceWithoutHistory = useCallback((action: WorkspaceAction) => {
    tagUndo.discardHistory();
    rawDispatch(action);
  }, [rawDispatch, tagUndo.discardHistory]);
  const openEditor = useCallback(() => selectTab('editor'), [selectTab]);
  const firstRunReady = dictionary.loaded && !dictionary.error &&
    [persistence, settingsPersistence, generationPersistence, ...presets.persistence].every((state) => state.loaded && !state.error);
  const hasExistingData = useMemo(
    () =>
      !isEmptyWorkspace(workspace) ||
      dictionary.entries.length > 0 ||
      presets.presets.length > 0 ||
      !!token.token ||
      !isDefaultSettings(settings) ||
      !isDefaultGeneration(generation),
    [workspace, dictionary.entries.length, presets.presets.length, token.token, settings, generation],
  );
  const firstRun = useFirstRun({
    ready: firstRunReady,
    // チュートリアルオーバーレイ表示中（読み込み中・失敗時・?tutorial=1 起動待ちを含む）は初回案内を保留し、終了後に自動表示する。
    suspended: tutorialOverlay.active || tutorialPendingAutoStart,
    hasExistingData,
    dictionary, workspace, dispatch: replaceWithoutHistory, presets, notify: show, onOpenEditor: openEditor,
  });

  const basePrompt = useMemo(
    () => buildPrompt(workspace.base, settings.weightSyntax),
    [workspace.base, settings.weightSyntax],
  );
  const characterPrompts = useMemo(
    () => buildCharacterPrompts(workspace.characters, settings.weightSyntax),
    [workspace.characters, settings.weightSyntax],
  );
  const negativePrompt = useMemo(
    () => buildCategoryPrompt(workspace.negative, settings.weightSyntax),
    [workspace.negative, settings.weightSyntax],
  );

  const copy = useCallback(
    async (text: string, label: string) => {
      if (!text) {
        show('ONのタグがありません');
        return;
      }
      show((await copyText(text)) ? `${label}をコピーしました` : 'コピーできませんでした');
    },
    [show],
  );

  const applySeed = useCallback(
    (seed: number) => {
      updateGeneration({ seed });
      show(`シード ${seed} を次の生成に使います`);
    },
    [updateGeneration, show],
  );

  const { getBackup, importBackup } = useBackupTransfer({
    dictionary,
    presets,
    workspace,
    dispatch: replaceWithoutHistory,
    settings,
    updateSettings,
    generation,
    updateGeneration,
    commitAll: tabSync.commitAll,
  });
  const openSettings = useCallback(() => setTab('settings'), []);
  const openDisclaimer = useCallback(() => {
    setTab('settings');
    setDisclaimerScrollPending(true);
  }, []);
  const consumeDisclaimerScroll = useCallback(() => setDisclaimerScrollPending(false), []);
  const toggleSettings = useCallback(() => {
    setTab((current) => (current === 'settings' ? lastWorkbenchTabRef.current : 'settings'));
  }, []);
  const openDictionary = useCallback(() => setTab('dictionary'), []);
  const openReferenceTab = useCallback(() => {
    setTab((current) => (current === 'editor' || current === 'generate' ? current : 'generate'));
    setDockOpenTab((prev) => ({ tab: 'reference', seq: prev.seq + 1 }));
  }, []);
  const handleUseAsReference = useCallback(
    async (image: GeneratedImage) => {
      const ok = await referenceImage.addFromBlob(image.blob, `生成画像（シード ${image.seed}）`);
      openReferenceTab();
      show(ok ? '参照画像に追加しました' : '参照画像を追加できませんでした');
    },
    [referenceImage.addFromBlob, openReferenceTab, show],
  );
  const ensurePreciseReferenceOffForInpaint = useCallback(
    async (okLabel = '一時 OFF にして開く'): Promise<boolean> => {
      if (referenceImage.activeItems.length === 0) return true;
      const ok = await dialogs.confirm(
        'インペイントでは精密参照を使えません。精密参照を一時 OFF にして切り替えますか？',
        { okLabel },
      );
      if (!ok) return false;
      referenceImage.disableAll();
      show('精密参照を一時 OFF にしました');
      return true;
    },
    [referenceImage.activeItems.length, referenceImage.disableAll, dialogs, show],
  );

  // 精密参照を後から追加・ON にした場合はインペイントを自動で一時 OFF にする（相互排他）
  const activeReferenceCount = referenceImage.activeItems.length;
  const prevActiveReferenceCountRef = useRef(activeReferenceCount);
  useEffect(() => {
    const prev = prevActiveReferenceCountRef.current;
    prevActiveReferenceCountRef.current = activeReferenceCount;
    if (activeReferenceCount > prev && inpaint.activeSession) {
      inpaint.setEnabled(false);
      show('精密参照を有効にしたため、インペイントを一時 OFF にしました');
    }
  }, [activeReferenceCount, inpaint.activeSession, inpaint.setEnabled, show]);

  const collapseDock = useCallback(() => {
    setDockCollapse((n) => n + 1);
  }, []);

  const handleStartInpaintFromImage = useCallback(
    async (image: GeneratedImage) => {
      if (!(await ensurePreciseReferenceOffForInpaint())) return;
      const ok = await inpaint.startFromBlob(image.blob, `生成画像（シード ${image.seed}）`, {
        width: image.width,
        height: image.height,
      });
      if (ok) collapseDock();
      else show('インペイント用の画像を読み込めませんでした');
    },
    [ensurePreciseReferenceOffForInpaint, inpaint.startFromBlob, collapseDock, show],
  );

  const handleStartInpaintFromFile = useCallback(
    async (file: File) => {
      if (!(await ensurePreciseReferenceOffForInpaint())) return;
      const ok = await inpaint.startFromFile(file);
      if (ok) collapseDock();
      else show('インペイント用の画像を読み込めませんでした');
    },
    [ensurePreciseReferenceOffForInpaint, inpaint.startFromFile, collapseDock, show],
  );

  const handleResumeInpaint = useCallback(async () => {
    if (!(await ensurePreciseReferenceOffForInpaint())) return;
    collapseDock();
    inpaint.resume();
  }, [ensurePreciseReferenceOffForInpaint, collapseDock, inpaint.resume]);

  const handleConfirmInpaint = useCallback(() => {
    if (referenceImage.activeItems.length > 0) {
      referenceImage.disableAll();
    }
    if (inpaint.confirm()) {
      collapseDock();
      show('インペイントを確定しました。「生成する」ボタンから実行できます');
    }
  }, [referenceImage.activeItems.length, referenceImage.disableAll, inpaint.confirm, collapseDock, show]);

  const handleToggleInpaintEnabled = useCallback(
    async (enabled: boolean) => {
      if (enabled) {
        if (!(await ensurePreciseReferenceOffForInpaint('一時 OFF にして有効化'))) return;
      }
      inpaint.setEnabled(enabled);
    },
    [ensurePreciseReferenceOffForInpaint, inpaint.setEnabled],
  );

  const handleDiscardInpaint = useCallback(async () => {
    const ok = await dialogs.confirm(
      'インペイントの一時保持データ（ベース画像とマスク）を完全に破棄しますか？',
      { okLabel: '破棄', danger: true },
    );
    if (!ok) return;
    inpaint.discard();
    show('インペイントの一時保持データを破棄しました');
  }, [dialogs, inpaint.discard, show]);

  const { blocker, startGenerate } = useGenerationControls({
    generator,
    token: token.token,
    basePrompt,
    characterPrompts,
    negativePrompt,
    settings,
    generation,
    activeReferences: inpaint.activeSession ? [] : referenceImage.activeItems,
    activeInpaint: inpaint.activeSession,
    show,
    onOpenSettings: openSettings,
    // チュートリアル中は練習用サンドボックスだけを操作させる。実生成の
    // ショートカット（Ctrl/⌘+Enter）と startGenerate の両方を止め、
    // 実 API を叩いて Anlas を消費しないようにする (#228 P1)。
    shortcutsDisabled: tabSync.busy || inpaint.open || tutorialOverlay.active || tutorialPendingAutoStart,
  });
  const latest = imageStore.images[0];
  const { unseenId, dismiss } = useLatestImageNotice(latest?.id, tab === 'generate');
  const showLatest = tab === 'editor' && !!latest && unseenId === latest.id;
  const promptImport = usePromptImportApply({
    ready: firstRunReady,
    settingsReady,
    workspace,
    presets,
    settings,
    generation,
    dictionaryEntries: dictionary.entries,
    dispatch,
    openEditor,
    notify: show,
  });
  const handleCharacterNegativeChange = useCallback(
    (characterNegativePrompt: string) => updateSettings({ characterNegativePrompt }),
    [updateSettings],
  );
  const handleThemeChange = useCallback(
    (theme: ThemePreference) => updateSettings({ theme }),
    [updateSettings],
  );
  const handleNsfwCheckEnabledChange = useCallback(
    (nsfwCheckEnabled: boolean) => updateSettings({ nsfwCheckEnabled }),
    [updateSettings],
  );
  const handleNsfwModelChange = useCallback(
    (nsfwModel: NsfwModelId) => updateSettings({ nsfwModel }),
    [updateSettings],
  );
  const handleSyntaxChange = useCallback(
    (weightSyntax: WeightSyntax) => updateSettings({ weightSyntax }),
    [updateSettings],
  );
  const handleClearSeed = useCallback(() => {
    updateGeneration({ seed: null });
    show('シードをランダムに戻しました');
  }, [updateGeneration, show]);

  const headerRef = useRef<HTMLElement>(null);
  useHeaderHeight(headerRef);

  const tutorialActive = tutorialOverlay.active;
  const tutorialSandbox = tutorialOverlay.sandbox;
  const activeWorkspace = tutorialActive ? tutorialSandbox.workspace : workspace;
  const activeDispatch = tutorialActive ? tutorialSandbox.dispatch : dispatch;
  const activeDictionary = tutorialActive ? tutorialSandbox.dictionary : dictionary;
  const activePresets = tutorialActive ? tutorialSandbox.presets : presets;
  const activeToken = tutorialActive ? tutorialSandbox.token : token;
  const activeGeneration = tutorialActive ? tutorialSandbox.generation : generation;
  const activeUpdateGeneration = tutorialActive ? tutorialSandbox.updateGeneration : updateGeneration;
  const activeSyntax = tutorialActive ? tutorialSandbox.syntax : settings.weightSyntax;
  const activeOnSyntaxChange = tutorialActive ? tutorialSandbox.setSyntax : handleSyntaxChange;
  const activeCharacterNegative = tutorialActive ? tutorialSandbox.characterNegative : settings.characterNegativePrompt;
  const activeOnCharacterNegativeChange = tutorialActive ? tutorialSandbox.setCharacterNegative : handleCharacterNegativeChange;
  const activeImages = tutorialActive ? tutorialSandbox.images : imageStore.images;
  const activeGenerating = tutorialActive ? tutorialSandbox.generating : generator.generating;
  const tutorialGenerator = useMemo(
    () => ({
      ...generator,
      generating: tutorialSandbox.generating,
      error: null,
      cancel: tutorialSandbox.cancelGenerate,
      dismissError: noop,
    }),
    [generator, tutorialSandbox.generating, tutorialSandbox.cancelGenerate],
  );
  const handleTutorialOpenSettings = useCallback(() => {
    tutorialOverlay.goToStep(7);
  }, [tutorialOverlay.goToStep]);
  const activeBasePrompt = useMemo(
    () => (tutorialActive ? buildPrompt(activeWorkspace.base, activeSyntax) : basePrompt),
    [tutorialActive, activeWorkspace.base, activeSyntax, basePrompt],
  );
  const activeCharacterPrompts = useMemo(
    () => (tutorialActive ? buildCharacterPrompts(activeWorkspace.characters, activeSyntax) : characterPrompts),
    [tutorialActive, activeWorkspace.characters, activeSyntax, characterPrompts],
  );
  const activeNegativePrompt = useMemo(
    () => (tutorialActive ? buildCategoryPrompt(activeWorkspace.negative, activeSyntax) : negativePrompt),
    [tutorialActive, activeWorkspace.negative, activeSyntax, negativePrompt],
  );
  const showWorkbench = tab === 'editor' || tab === 'generate';

  return (
    <div className="app">
      <header ref={headerRef} className="app-header" data-occludes inert={tabSync.busy || tutorialActive || undefined}>
        <h1 className="app-title" aria-label="nai-tagdeck">
          <BrandIcon className="brand-icon" width={24} height={24} />
          <BrandWordmark className="brand-wordmark" width={108} height={24} />
        </h1>
        <nav className="tabbar" aria-label="画面切り替え" data-occludes>
          {PRIMARY_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`tab tab-${t.key}`}
              title={t.label}
              aria-current={tab === t.key ? 'page' : undefined}
              onClick={() => selectTab(t.key)}
            >
              {t.icon}
              <span className="tab-label">{t.label}</span>
              {t.key === 'generate' &&
                (activeGenerating ? (
                  <>
                    <span className="spinner spinner-small" aria-hidden="true" />
                    <span className="visually-hidden">（生成中）</span>
                  </>
                ) : (
                  activeImages.length > 0 && (
                    <span className="tab-count">
                      {activeImages.length}
                      <span className="visually-hidden">枚</span>
                    </span>
                  )
                ))}
            </button>
          ))}
        </nav>
        <div className="header-actions" data-occludes>
          <SeedLock seed={activeGeneration.seed} onClearSeed={tutorialActive ? tutorialSandbox.clearSeed : handleClearSeed} />
          <AnlasBalance anlas={anlas} />
          <button
            type="button"
            className="tab tab-settings"
            aria-label="設定"
            title={tab === 'settings' ? '元の画面へ戻る' : '設定'}
            aria-current={tab === 'settings' || tab === 'dictionary' ? 'page' : undefined}
            onClick={toggleSettings}
          >
            <SettingsIcon />
          </button>
        </div>
      </header>
      <SwUpdateNotice />
      <TabSyncNotice
        conflict={tabSync.conflict}
        dbBlocked={tabSync.dbBlocked}
        busy={tabSync.busy}
        error={tabSync.error}
        onReload={tabSync.reloadLatest}
        onPrefer={tabSync.preferLocal}
      />

      <AppErrorBanners
        loadError={tabSync.loadError}
        migrationError={tabSync.migrationError}
        retryDisabled={tabSync.busy || tabSync.bridge.locked}
        onRetryMigration={tabSync.retryMigration}
        dictionaryError={dictionary.error}
        persistenceErrors={[
          ...(tabSync.migrationError ? [] : [{ id: 'workspace', error: persistence.error }]),
          { id: 'settings', error: settingsPersistence.error },
          { id: 'generation', error: generationPersistence.error },
          ...presets.persistence.map((state, index) => ({ id: `preset-${index}`, error: state.error })),
        ]}
      />
      <main className="app-main" inert={tabSync.busy || undefined}>
        {/* 編集と生成は、広い画面では左右に並べ、狭い画面ではタブで切り替える（どちらも表示したまま CSS で隠す） */}
        <div
          ref={workbenchRef}
          className={`workbench${split.dragging ? ' is-resizing' : ''}`}
          data-tab={tab}
          hidden={!showWorkbench}
          style={split.style}
        >
          <div className="pane pane-editor">
            <Editor
              workspace={activeWorkspace}
              dispatch={activeDispatch}
              loaded={tutorialActive ? true : loaded}
              dictionary={activeDictionary}
              syntax={activeSyntax}
              onCopy={copy}
              notify={show}
              presets={activePresets}
              onPickPng={tutorialActive ? undefined : promptImport.pickPng}
              onReadPng={tutorialActive ? undefined : promptImport.openPromptImport}
              characterNegative={activeCharacterNegative}
              onCharacterNegativeChange={activeOnCharacterNegativeChange}
              generation={activeGeneration}
              settingsReady={tutorialActive ? true : settingsReady}
              workspaceReady={tutorialActive ? true : loaded}
              canvasSize={resolveSize(activeGeneration)}
              shown={tab === 'editor'}
            />
          </div>
          <div
            className="workbench-splitter"
            role="separator"
            aria-orientation="vertical"
            aria-label="編集エリアと画像エリアの幅を調整"
            aria-valuemin={Math.round(MIN_GENERATE_RATIO * 100)}
            aria-valuemax={Math.round(MAX_GENERATE_RATIO * 100)}
            aria-valuenow={split.ratioPercent}
            aria-disabled={tutorialActive || undefined}
            tabIndex={tutorialActive ? -1 : 0}
            title="ドラッグして幅を変更（ダブルクリックで初期幅に戻す）"
            onPointerDown={tutorialActive ? undefined : split.onPointerDown}
            onPointerMove={tutorialActive ? undefined : split.onPointerMove}
            onPointerUp={tutorialActive ? undefined : split.onPointerUp}
            onPointerCancel={tutorialActive ? undefined : split.onPointerCancel}
            onDoubleClick={tutorialActive ? undefined : split.reset}
            onKeyDown={tutorialActive ? undefined : split.onKeyDown}
          />
          <div className="pane pane-generate" onClick={hideDockOnImageClick}>
            <Gallery
              images={activeImages}
              generating={activeGenerating}
              pendingSize={!tutorialActive && inpaint.activeSession ? { width: inpaint.activeSession.width, height: inpaint.activeSession.height } : resolveSize(activeGeneration)}
              evictedCount={tutorialActive ? 0 : imageStore.evictedCount}
              onDismissEviction={tutorialActive ? noop : imageStore.dismissEviction}
              onRemove={tutorialActive ? tutorialSandbox.removeImage : imageStore.remove}
              onClear={tutorialActive ? tutorialSandbox.clearImages : imageStore.clear}
              onUseSeed={tutorialActive ? tutorialSandbox.applySeed : applySeed}
              onDownloaded={tutorialActive ? tutorialSandbox.markDownloaded : imageStore.markDownloaded}
              onTogglePin={tutorialActive ? tutorialSandbox.togglePinned : imageStore.togglePinned}
              onPickPng={tutorialActive ? undefined : promptImport.pickPng}
              onReadPng={tutorialActive ? undefined : promptImport.openPromptImport}
              onUseAsReference={tutorialActive ? undefined : handleUseAsReference}
              nsfwCheckEnabled={settings.nsfwCheckEnabled}
              nsfwModel={settings.nsfwModel}
              onInpaint={tutorialActive ? undefined : (img) => { void handleStartInpaintFromImage(img); }}
              onOpenDisclaimer={tutorialActive ? undefined : openDisclaimer}
            />
            {/* プロンプト・生成設定・参照画像ドックと生成バーを 1 つの統合生成コンソールとして結合する */}
            <div className="generate-console">
              <GenerateDock
                collapseSignal={dockCollapse}
                openTabSignal={dockOpenTab}
                referenceActive={tutorialActive ? false : referenceImage.activeItems.length > 0}
                referenceCount={tutorialActive ? 0 : referenceImage.activeItems.length}
                history={tutorialActive ? TUTORIAL_DISABLED_HISTORY : tagUndo}
                error={tutorialActive ? null : generator.error}
                onDismissError={tutorialActive ? noop : generator.dismissError}
                promptPanel={
                  <PromptPreview
                    basePrompt={activeBasePrompt}
                    characterPrompts={activeCharacterPrompts}
                    syntax={activeSyntax}
                    onSyntaxChange={activeOnSyntaxChange}
                    onCopy={copy}
                    negativePrompt={activeNegativePrompt}
                    mode={activeGeneration.mode}
                    characterNegative={activeCharacterNegative}
                  />
                }
                generatePanel={
                  <GeneratePanel
                    generation={activeGeneration}
                    onGenerationChange={activeUpdateGeneration}
                    token={activeToken}
                    onOpenSettings={tutorialActive ? handleTutorialOpenSettings : openSettings}
                  />
                }
                referencePanel={
                  tutorialActive ? (
                    <p className="hint">チュートリアル中は精密参照・インペイントの操作は無効です。</p>
                  ) : (
                    <ReferencePanel
                      reference={referenceImage}
                      inpaint={inpaint}
                      onStartInpaintFile={(file) => { void handleStartInpaintFromFile(file); }}
                      onResumeInpaint={() => { void handleResumeInpaint(); }}
                      onToggleInpaintEnabled={(enabled) => { void handleToggleInpaintEnabled(enabled); }}
                      onDiscardInpaint={() => { void handleDiscardInpaint(); }}
                    />
                  )
                }
              />
              {/* 生成ボタンとサイズは、編集タブでも常に下部に置くバーへ移した */}
              <GenerateBar
                generation={activeGeneration}
                onGenerationChange={activeUpdateGeneration}
                generator={tutorialActive ? tutorialGenerator : generator}
                token={activeToken}
                blocker={tutorialActive ? null : blocker}
                onGenerate={tutorialActive ? tutorialSandbox.simulateGenerate : startGenerate}
                anlas={tutorialActive ? undefined : anlas}
                referenceCount={tutorialActive ? 0 : referenceImage.activeItems.length}
                activeReferences={tutorialActive ? [] : referenceImage.activeItems}
                onDisableReference={tutorialActive ? undefined : referenceImage.disableAll}
                onOpenReferenceTab={tutorialActive ? undefined : openReferenceTab}
                inpaintSession={tutorialActive ? null : inpaint.activeSession}
                onResumeInpaint={tutorialActive ? undefined : () => { void handleResumeInpaint(); }}
                onDisableInpaint={tutorialActive ? undefined : () => inpaint.setEnabled(false)}
              />
            </div>
          </div>
        </div>
        {tab === 'dictionary' && (
          <ChunkErrorBoundary>
            <Suspense fallback={<ScreenLoadingFallback />}>
              <DictionaryView
                dictionary={dictionary}
                notify={show}
                locked={tabSync.bridge.locked}
                reloadCount={tabSync.reloadCount}
                onBackToSettings={openSettings}
              />
            </Suspense>
          </ChunkErrorBoundary>
        )}
        {tab === 'settings' && (
          <ChunkErrorBoundary>
            <Suspense fallback={<ScreenLoadingFallback />}>
              <SettingsView
                token={activeToken}
                anlas={tutorialActive ? undefined : anlas}
                notify={show}
                theme={settings.theme}
                onThemeChange={tutorialActive ? noop : handleThemeChange}
                nsfwCheckEnabled={settings.nsfwCheckEnabled}
                onNsfwCheckEnabledChange={tutorialActive ? noop : handleNsfwCheckEnabledChange}
                nsfwModel={settings.nsfwModel}
                onNsfwModelChange={tutorialActive ? noop : handleNsfwModelChange}
                getBackup={getBackup}
                onImportBackup={tutorialActive ? noopAsync : importBackup}
                onResetAll={tutorialActive ? noop : onResetAll}
                onShowFirstRun={tutorialActive ? noop : firstRun.showGuide}
                firstRunDisabled={tutorialActive || !firstRunReady || firstRun.busy}
                backupImportDisabled={tutorialActive || !storesLoaded || tabSync.bridge.locked}
                reloadCount={tabSync.reloadCount}
                onOpenDictionary={tutorialActive ? undefined : openDictionary}
                dictionaryCount={dictionary.entries.length}
                scrollToDisclaimer={tutorialActive ? false : disclaimerScrollPending}
                onDisclaimerScrolled={tutorialActive ? noop : consumeDisclaimerScroll}
                onStartTutorial={tutorialActive ? undefined : tutorialOverlay.start}
                tutorialMode={tutorialActive}
              />
            </Suspense>
          </ChunkErrorBoundary>
        )}
      </main>

      <input
        ref={promptImport.pngInputRef}
        type="file"
        accept="image/png,.png"
        hidden
        onChange={promptImport.onPngFileChange}
      />
      {promptImport.promptSource && firstRunReady && (
        <ChunkErrorBoundary>
          <Suspense fallback={null}>
            <PromptImportDialog
              source={promptImport.promptSource}
              entries={dictionary.entries}
              onCancel={promptImport.closePromptImport}
              onApply={promptImport.applyPrompt}
            />
          </Suspense>
        </ChunkErrorBoundary>
      )}
      {inpaint.open && inpaint.session && (
        <ChunkErrorBoundary>
          <Suspense fallback={null}>
            <InpaintDialog
              session={inpaint.session}
              onConfirm={handleConfirmInpaint}
              onClose={inpaint.close}
              onDiscard={() => {
                inpaint.discard();
                show('インペイントの一時保持データを破棄しました');
              }}
              onPushStroke={inpaint.pushStroke}
              onUndoMask={inpaint.undoMask}
              onRedoMask={inpaint.redoMask}
              onClearMask={inpaint.clearMask}
              onStrengthChange={inpaint.setStrength}
              onAddOriginalImageChange={inpaint.setAddOriginalImage}
              onBrushRadiusChange={inpaint.setBrushRadius}
              onMaskColorChange={inpaint.setMaskColor}
              onMaskOpacityChange={inpaint.setMaskOpacity}
            />
          </Suspense>
        </ChunkErrorBoundary>
      )}

      {showLatest && latest && (
        <LatestPreview image={latest} onOpen={() => selectTab('generate')} onDismiss={dismiss} />
      )}

      {tutorialOverlay.active && (
        tutorialOverlay.status === 'loading' ? (
          <TutorialOverlayLoading onClose={tutorialOverlay.close} />
        ) : tutorialOverlay.status === 'error' ? (
          <TutorialOverlayError
            message="チュートリアルの練習データを読み込めませんでした。"
            onRetry={tutorialOverlay.retry}
            onClose={tutorialOverlay.close}
          />
        ) : (
          <ChunkErrorBoundary
            renderFallback={({ reload }) => (
              <TutorialOverlayError
                message="チュートリアル画面の読み込みに失敗しました。"
                onReload={reload}
                onClose={tutorialOverlay.close}
              />
            )}
          >
            <Suspense fallback={<TutorialOverlayLoading onClose={tutorialOverlay.close} />}>
              <TutorialOverlay
                step={tutorialOverlay.step}
                stepIndex={tutorialOverlay.stepIndex}
                totalSteps={tutorialOverlay.totalSteps}
                showStepList={tutorialOverlay.showStepList}
                onToggleStepList={() => tutorialOverlay.setShowStepList((v) => !v)}
                feedback={tutorialOverlay.feedback}
                stepCompleted={tutorialOverlay.stepCompleted}
                onPrev={tutorialOverlay.prevStep}
                onNext={tutorialOverlay.nextStep}
                onSelectStep={tutorialOverlay.goToStep}
                onClose={tutorialOverlay.close}
                onEditButtonClick={tutorialOverlay.notifyEditOpened}
              />
            </Suspense>
          </ChunkErrorBoundary>
        )
      )}

      <Toast ref={toastRef} />
    </div>
  );
}


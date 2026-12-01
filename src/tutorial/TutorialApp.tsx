import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { TokenStorage } from '../lib/token';
import type { WeightSyntax } from '../types';
import { maskToken } from '../lib/token';
import { emptyWorkspace, workspaceReducer } from '../lib/workspace';
import { buildCharacterPrompts, buildPrompt } from '../lib/prompt';
import { copyText } from '../lib/browser';
import { SIZE_PRESETS, type SizeKey } from '../lib/generation';
import { referenceTypeLabel } from '../lib/referenceImage';
import type { PreciseReferenceType } from '../lib/novelai';
import { PromptPreview } from '../components/PromptPreview';
import { SizePicker } from '../components/SizePicker';
import { Toast, type ToastHandle } from '../components/Toast';
import { SettingsIcon } from '../components/icons';
import { SampleIllustration } from './SampleIllustration';
import { TutorialCoachPopover } from './TutorialCoachPopover';
import { TutorialTagEditor } from './TutorialTagEditor';
import {
  TutorialGalleryRetentionPanel,
  TutorialViewerNsfwPanel,
  type PracticeGalleryItem,
} from './TutorialPhase3Panels';
import {
  TutorialInpaintPanel,
  TutorialReferencePanel,
  type PracticeInpaintState,
  type PracticeReferenceState,
} from './TutorialPhase4Panels';
import {
  NOVELAI_URL,
  PRACTICE_TOKEN,
  TUTORIAL_CHAPTERS,
  TUTORIAL_PHASES,
  TUTORIAL_STEPS,
  createTutorialDictionary,
  createTutorialSampleWorkspace,
  parseTutorialLocation,
  stepIndexByPhase,
  stepIndexByScene,
  type CoachFeedback,
  type TutorialMode,
  type TutorialPhaseNumber,
  type TutorialStepId,
} from './tutorialData';
import type { TutorialSceneId } from '../lib/tutorialLinks';

type WorkbenchTab = 'editor' | 'generate' | 'settings';

const INITIAL_GALLERY_ITEMS: readonly PracticeGalleryItem[] = [
  {
    id: 'tut-img-1',
    seed: 184920314,
    label: '最新（#30）',
    sunset: true,
    hat: false,
    pinned: false,
    downloaded: false,
    sizeMb: 2.8,
  },
  {
    id: 'tut-img-2',
    seed: 184920201,
    label: 'お気に入り候補（#29）',
    sunset: true,
    hat: true,
    pinned: false,
    downloaded: false,
    sizeMb: 2.6,
  },
  {
    id: 'tut-img-3',
    seed: 184919980,
    label: '最も古い画像（#1）',
    sunset: false,
    hat: true,
    pinned: false,
    downloaded: false,
    sizeMb: 2.5,
  },
];

const INITIAL_INPAINT: PracticeInpaintState = {
  maskCells: [false, false, false, false, false, false, false, false, false],
  history: [],
  tool: 'brush',
  strength: 0.7,
  addOriginalImage: true,
  confirmed: false,
  enabled: false,
};

const INITIAL_REFERENCE: PracticeReferenceState = {
  attached: false,
  enabled: false,
  type: 'character',
  strength: 0.6,
};

function stepNeedsSample(id: TutorialStepId | undefined): boolean {
  return (
    id === 'editor-add-background' ||
    id === 'editor-adjust-weight' ||
    id === 'editor-toggle-hat' ||
    id === 'generate-run' ||
    id === 'gallery-retention' ||
    id === 'viewer-details' ||
    id === 'inpaint-mask' ||
    id === 'reference-v5' ||
    id === 'complete'
  );
}

function defaultTabForStep(id: TutorialStepId): WorkbenchTab {
  if (id === 'register-paste' || id === 'register-save') return 'settings';
  if (
    id === 'generate-run' ||
    id === 'gallery-retention' ||
    id === 'viewer-details' ||
    id === 'inpaint-mask' ||
    id === 'reference-v5' ||
    id === 'complete'
  ) {
    return 'generate';
  }
  return 'editor';
}

export function TutorialApp({ initialSearch }: { initialSearch?: string }) {
  const initial = useMemo(
    () => parseTutorialLocation(initialSearch ?? (typeof window !== 'undefined' ? window.location.search : '')),
    [initialSearch],
  );
  const initialStep = TUTORIAL_STEPS[initial.stepIndex] ?? TUTORIAL_STEPS[0]!;
  const [stepIndex, setStepIndex] = useState(initial.stepIndex);
  const [mode, setMode] = useState<TutorialMode>('try');
  const [paused, setPaused] = useState(false);
  const [showChapters, setShowChapters] = useState(initial.showChapters);
  const [showCopyGuide, setShowCopyGuide] = useState(false);
  const [appTab, setAppTab] = useState<WorkbenchTab>(() => defaultTabForStep(initialStep.id));
  const [feedback, setFeedback] = useState<CoachFeedback | null>(null);

  // 練習用ステート（メモリ内のみ。IndexedDB / localStorage / sessionStorage / API には一切触れない）
  const [practiceClipboard, setPracticeClipboard] = useState('');
  const [tokenInput, setTokenInput] = useState('');
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [tokenStorage, setTokenStorage] = useState<TokenStorage>('session');
  const [savedToken, setSavedToken] = useState<string | null>(null);
  const needsInitialSample = useMemo(() => stepNeedsSample(initialStep.id), [initialStep.id]);
  const [sampleLoaded, setSampleLoaded] = useState(needsInitialSample);
  const [syntax, setSyntax] = useState<WeightSyntax>('numeric');
  const [workspace, dispatch] = useReducer(
    workspaceReducer,
    needsInitialSample,
    (load) => (load ? createTutorialSampleWorkspace() : emptyWorkspace()),
  );
  const entries = useMemo(() => createTutorialDictionary(), []);
  const [sizeKey, setSizeKey] = useState<SizeKey>('portrait');
  const [generated, setGenerated] = useState(initialStep.id === 'complete');

  // フェーズ 3 練習用ステート
  const [galleryItems, setGalleryItems] = useState<PracticeGalleryItem[]>(() => [...INITIAL_GALLERY_ITEMS]);
  const [galleryCount, setGalleryCount] = useState(30);
  const [galleryUsedMb, setGalleryUsedMb] = useState(78.4);
  const [evictedLabel, setEvictedLabel] = useState<string | null>(null);
  const [galleryPracticed, setGalleryPracticed] = useState(false);
  const [viewerPracticed, setViewerPracticed] = useState(false);
  const [lockedSeed, setLockedSeed] = useState<number | null>(null);

  // フェーズ 4 練習用ステート
  const [inpaint, setInpaint] = useState<PracticeInpaintState>(INITIAL_INPAINT);
  const [reference, setReference] = useState<PracticeReferenceState>(INITIAL_REFERENCE);

  const stageContainerRef = useRef<HTMLDivElement>(null);
  const toastRef = useRef<ToastHandle>(null);
  const notify = useCallback((message: string) => {
    toastRef.current?.show(message);
  }, []);

  const step = TUTORIAL_STEPS[stepIndex] ?? TUTORIAL_STEPS[0]!;
  const currentChapter = TUTORIAL_CHAPTERS.find((c) => c.id === step.chapterId) ?? TUTORIAL_CHAPTERS[0]!;

  // ステップに応じて前提となる練習用状態を自然に整える
  const syncStateForStep = useCallback((targetIndex: number) => {
    const target = TUTORIAL_STEPS[targetIndex];
    if (!target) return;
    setAppTab(defaultTabForStep(target.id));
    setFeedback(null);

    if (target.id === 'register-paste' || target.id === 'register-save') {
      setPracticeClipboard((prev) => prev || PRACTICE_TOKEN);
    }
    if (target.id === 'register-save') {
      setTokenInput((prev) => prev || PRACTICE_TOKEN);
    }
    if (stepNeedsSample(target.id)) {
      setSampleLoaded((loaded) => {
        if (!loaded) {
          dispatch({ type: 'replace', workspace: createTutorialSampleWorkspace() });
        }
        return true;
      });
    }
    if (target.id === 'generate-run') {
      setGenerated(false);
    }
    if (target.id === 'complete') {
      setGenerated(true);
    }
  }, []);

  const goToStep = useCallback(
    (nextIndex: number) => {
      const clamped = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, nextIndex));
      syncStateForStep(clamped);
      setStepIndex(clamped);
      setTokenError(null);
      setShowChapters(false);
    },
    [syncStateForStep],
  );

  const goToScene = useCallback(
    (scene: TutorialSceneId) => {
      goToStep(stepIndexByScene(scene));
    },
    [goToStep],
  );

  const goToPhase = useCallback(
    (phase: TutorialPhaseNumber) => {
      goToStep(stepIndexByPhase(phase));
    },
    [goToStep],
  );

  const advance = useCallback(() => {
    if (stepIndex < TUTORIAL_STEPS.length - 1) {
      goToStep(stepIndex + 1);
    }
  }, [stepIndex, goToStep]);

  const handleLoadSample = useCallback(() => {
    dispatch({ type: 'replace', workspace: createTutorialSampleWorkspace() });
    setSampleLoaded(true);
    notify('練習用の見本タグと辞書を読み込みました');
    if (step.id === 'editor-load-sample') {
      goToStep(stepIndex + 1);
    }
  }, [goToStep, notify, step.id, stepIndex]);

  const handleSizeChange = useCallback(
    (nextSize: SizeKey) => {
      const prevLabel = SIZE_PRESETS.find((s) => s.key === sizeKey)?.label ?? sizeKey;
      const nextLabel = SIZE_PRESETS.find((s) => s.key === nextSize)?.label ?? nextSize;
      setSizeKey(nextSize);
      setFeedback({
        action: `出力サイズを「${nextLabel}」に変更しました`,
        before: prevLabel,
        after: nextLabel,
        point: '下部生成バーのピクトグラムから、メニューを開かずに縦・横・正方形をすぐ切り替えられます。',
      });
    },
    [sizeKey],
  );

  const handleSyntaxChange = useCallback(
    (nextSyntax: WeightSyntax) => {
      const prevLabel = syntax === 'numeric' ? '数値記法（1.2::tag::）' : '波括弧（{tag}）';
      const nextLabel = nextSyntax === 'numeric' ? '数値記法（1.2::tag::）' : '波括弧（{tag}）';
      setSyntax(nextSyntax);
      setFeedback({
        action: `強調記法を「${nextLabel}」へ切り替えました`,
        before: prevLabel,
        after: nextLabel,
        point: 'NovelAI V5 では数値記法と波括弧記法の両方に対応しており、プレビューに即座に反映されます。',
      });
    },
    [syntax],
  );

  const handleSimulateLimit = useCallback(() => {
    setGalleryItems((prev) => {
      const oldestUnpinnedIdx = [...prev].reverse().findIndex((item) => !item.pinned);
      const targetIdx = oldestUnpinnedIdx >= 0 ? prev.length - 1 - oldestUnpinnedIdx : prev.length - 1;
      const evicted = prev[targetIdx];
      const nextSeed = 184920315 + Math.floor(Math.random() * 100);
      const added: PracticeGalleryItem = {
        id: `tut-img-new-${Date.now()}`,
        seed: nextSeed,
        label: '新規生成（#31）',
        sunset: true,
        hat: false,
        pinned: false,
        downloaded: false,
        sizeMb: 2.6,
      };
      const remaining = prev.filter((_, idx) => idx !== targetIdx);
      if (evicted) {
        setEvictedLabel(evicted.label);
        setFeedback({
          action: '履歴上限（30 枚）で追加生成をシミュレートしました',
          before: `保持中: ${prev.map((i) => i.label).join(' / ')}`,
          after: `「${evicted.label}」が自動破棄され、新規画像を追加`,
          point: '履歴が最大 30 枚・80 MB に達すると、未ピン留めの古い画像から自動破棄されます。残したい画像はピン留め＋ダウンロードが安全です。',
        });
      }
      return [added, ...remaining];
    });
    setGalleryCount(30);
    setGalleryUsedMb(79.6);
    setGalleryPracticed(true);
    notify('上限到達時の自動破棄をシミュレートしました');
  }, [notify]);

  const handleToggleGalleryPin = useCallback(
    (id: string) => {
      setGalleryItems((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;
          const nextPinned = !item.pinned;
          setFeedback({
            action: `「${item.label}」のピン留めを ${nextPinned ? 'ON' : 'OFF'} にしました`,
            before: item.pinned ? 'ピン留め中（上限破棄から保護）' : '未ピン留め（上限時に破棄対象）',
            after: nextPinned ? 'ピン留め中（上限破棄から保護）' : '未ピン留め（上限時に破棄対象）',
            point: 'ピン留めすると上限到達時の自動破棄から保護され、ZIP まとめ保存の対象にもなります（ただしタブ閉じでは消えます）。',
          });
          return { ...item, pinned: nextPinned };
        }),
      );
      setGalleryPracticed(true);
    },
    [],
  );

  const handleGalleryDownload = useCallback(
    (id: string) => {
      setGalleryItems((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;
          setFeedback({
            action: `「${item.label}」を PNG 保存（練習）しました`,
            before: item.downloaded ? 'DL済み' : '未保存',
            after: 'DL済み（練習状態）',
            point: '生成画像はメモリ一時保持のため、残したい画像は PNG ダウンロードで端末へ保存しておくと安心です。',
          });
          return { ...item, downloaded: true };
        }),
      );
      setGalleryPracticed(true);
      notify('PNG ダウンロードを練習しました（実ファイルは保存しません）');
    },
    [notify],
  );

  const handleToggleMaskCell = useCallback((idx: number) => {
    setInpaint((prev) => {
      const nextPainted = prev.tool === 'brush';
      if (prev.maskCells[idx] === nextPainted) return prev;
      const nextCells = prev.maskCells.map((v, i) => (i === idx ? nextPainted : v));
      const beforeCount = prev.maskCells.filter(Boolean).length;
      const afterCount = nextCells.filter(Boolean).length;
      setFeedback({
        action: nextPainted ? 'マスク領域を塗りつぶしました' : '消しゴムでマスクを消去しました',
        before: `マスク済み ${beforeCount} / 9 領域`,
        after: `マスク済み ${afterCount} / 9 領域`,
        point: '白く塗った範囲だけが描き直しの対象になります。失敗しても「元に戻す」や「消しゴム」で修正できます。',
      });
      return { ...prev, maskCells: nextCells, history: [...prev.history, prev.maskCells] };
    });
  }, []);

  const handleInpaintUndo = useCallback(() => {
    setInpaint((prev) => {
      if (prev.history.length === 0) return prev;
      const last = prev.history[prev.history.length - 1]!;
      return { ...prev, maskCells: last, history: prev.history.slice(0, -1) };
    });
  }, []);

  const handleConfirmInpaint = useCallback(() => {
    setInpaint((prev) => {
      setFeedback({
        action: 'インペイントのマスクを確定しました',
        before: '通常生成モード',
        after: `インペイント中（832×1216 / 強さ ${prev.strength.toFixed(2)}）`,
        point: '確定すると下部生成バーに「インペイント中」が表示され、通常の「生成する」ボタンから部分描き直しを実行できます。精密参照とは同時使用できません。',
      });
      return { ...prev, confirmed: true, enabled: true };
    });
    setReference((prev) => (prev.enabled ? { ...prev, enabled: false } : prev));
    notify('インペイントを確定しました（下部バーに状態が表示されます）');
  }, [notify]);

  const handleAttachReference = useCallback(() => {
    setReference((prev) => {
      const next: PracticeReferenceState = { ...prev, attached: true, enabled: true };
      setFeedback({
        action: '練習用の精密参照画像をセットしました',
        before: '参照画像なし（0 Anlas / Opus 無料枠内）',
        after: `精密参照 ON（${referenceTypeLabel(next.type)} / +5 Anlas）`,
        point: '精密参照は Opus の無料枠対象外で、有効な参照画像 1 枚あたり +5 Anlas 消費します。不要なときは下部バーの「一時 OFF」で戻せます。',
      });
      return next;
    });
    setInpaint((prev) => (prev.enabled ? { ...prev, enabled: false } : prev));
    notify('練習用参照画像をセットしました（+5 Anlas 見積もり）');
  }, [notify]);

  const handleReferenceTypeChange = useCallback((type: PreciseReferenceType) => {
    setReference((prev) => {
      setFeedback({
        action: `参照タイプを「${referenceTypeLabel(type)}」へ変更しました`,
        before: referenceTypeLabel(prev.type),
        after: referenceTypeLabel(type),
        point: 'キャラクター（顔や特徴）・スタイル（画風）・衣装など、引き継ぎたい要素に合わせてタイプを選べます。',
      });
      return { ...prev, type };
    });
  }, []);

  const performDemoAction = useCallback(() => {
    switch (step.id) {
      case 'example-overview':
      case 'token-open-settings':
      case 'token-open-account':
      case 'token-get-persistent':
      case 'token-overwrite':
        advance();
        break;
      case 'token-copy':
        setPracticeClipboard(PRACTICE_TOKEN);
        notify('練習用トークンをコピーしました');
        advance();
        break;
      case 'register-paste':
        setTokenInput(PRACTICE_TOKEN);
        setTokenError(null);
        advance();
        break;
      case 'register-save':
        setSavedToken(PRACTICE_TOKEN);
        notify('練習用トークンを保存しました（練習画面内のみ）');
        advance();
        break;
      case 'editor-load-sample':
        handleLoadSample();
        break;
      case 'editor-add-background': {
        const added = workspace.base.background.some(
          (t) => t.enabled && t.tag.toLowerCase() !== 'evening street',
        );
        if (added) {
          advance();
        } else {
          dispatch({ type: 'add', target: 'base', category: 'background', tag: 'sunset' });
          setFeedback({
            action: 'お手本：ベースに背景タグ「sunset」を追加しました',
            before: buildPrompt(workspace.base, syntax),
            after: `${buildPrompt(workspace.base, syntax)}, sunset`,
            point: '日本語「夕焼け」から検索して選ぶと、背景カテゴリへ自動で追加されます。',
          });
          notify('ベースに背景タグ「sunset」を追加しました');
        }
        break;
      }
      case 'editor-adjust-weight': {
        const target =
          workspace.base.background.find((t) => t.enabled && t.tag.toLowerCase() === 'sunset') ??
          workspace.base.background[0];
        const adjusted = workspace.base.background.some((t) => Math.abs(t.weight - 1) > 0.01);
        if (adjusted || !target) {
          advance();
        } else {
          dispatch({ type: 'setWeight', target: 'base', category: 'background', id: target.id, weight: 1.2 });
          setFeedback({
            action: `お手本：「${target.tag}」の重みを 1.0 → 1.2 に上げました`,
            before: target.tag,
            after: `1.2::${target.tag}::`,
            point: '重みを変えると強調記法が自動生成され、イラストの表現も強まります。',
          });
          notify(`「${target.tag}」の重みを 1.2 に変更しました`);
        }
        break;
      }
      case 'editor-toggle-hat': {
        const char = workspace.characters[0];
        const hat = char?.tags.outfit.find((t) => t.tag.toLowerCase() === 'hat');
        if (hat && !hat.enabled) {
          advance();
        } else if (char && hat?.enabled) {
          dispatch({ type: 'toggle', target: char.id, category: 'outfit', id: hat.id });
          setFeedback({
            action: 'お手本：キャラの「hat」を OFF にしました',
            before: 'girl, long hair, coat, hat, walking',
            after: 'girl, long hair, coat, walking',
            point: 'OFF にしたタグは編集欄に残ったままプロンプトからだけ外れます。',
          });
          notify('キャラの「hat」を OFF にしました');
        } else {
          advance();
        }
        break;
      }
      case 'generate-run':
        setGenerated(true);
        notify('生成例を表示しました');
        advance();
        break;
      case 'gallery-retention':
        if (galleryPracticed) advance();
        else handleSimulateLimit();
        break;
      case 'viewer-details':
        if (viewerPracticed) advance();
        else {
          setViewerPracticed(true);
          setLockedSeed(184920314);
          setFeedback({
            action: 'お手本：画像詳細のシード固定・NSFW ローカル判定を確認しました',
            before: 'ランダムシード',
            after: '固定シード 184920314（2 モデル判定済み）',
            point: '画像詳細画面からシード固定・比較・ローカル NSFW 判定をまとめて確認できます。',
          });
        }
        break;
      case 'inpaint-mask':
        if (inpaint.confirmed) advance();
        else {
          setInpaint((prev) => ({
            ...prev,
            maskCells: [false, false, false, false, true, false, false, false, false],
            confirmed: true,
            enabled: true,
          }));
          setFeedback({
            action: 'お手本：中央をマスク塗りして確定しました',
            before: '通常生成モード',
            after: 'インペイント中（832×1216 / 強さ 0.70）',
            point: '下部生成バーの「インペイント中」から一時 OFF や再編集へ戻れます。',
          });
        }
        break;
      case 'reference-v5':
        if (reference.attached) advance();
        else handleAttachReference();
        break;
      case 'complete':
        break;
    }
  }, [
    advance,
    galleryPracticed,
    handleAttachReference,
    handleLoadSample,
    handleSimulateLimit,
    inpaint.confirmed,
    notify,
    reference.attached,
    step.id,
    syntax,
    viewerPracticed,
    workspace.base,
    workspace.characters,
  ]);

  // 「見るだけ」モード時の自動進行
  useEffect(() => {
    if (mode !== 'watch' || paused || showChapters || step.autoAdvanceMs <= 0) return;
    const timer = window.setTimeout(() => {
      performDemoAction();
    }, step.autoAdvanceMs);
    return () => window.clearTimeout(timer);
  }, [mode, paused, showChapters, step.autoAdvanceMs, performDemoAction]);

  const handleCopyPrompt = useCallback(
    async (text: string, label: string) => {
      if (!text) return;
      const ok = await copyText(text).catch(() => false);
      notify(ok ? `${label}をコピーしました` : 'コピーできませんでした');
    },
    [notify],
  );

  const sunsetTag = workspace.base.background.find((t) => t.enabled && /sunset/i.test(t.tag));
  const hasSunset = Boolean(sunsetTag);
  const sunsetWeight = sunsetTag?.weight ?? 1;
  const hasHat = workspace.characters[0]?.tags.outfit.some((t) => t.enabled && /^hat$/i.test(t.tag)) ?? true;
  const selectedPreset = SIZE_PRESETS.find((s) => s.key === sizeKey) ?? SIZE_PRESETS[0]!;
  const basePrompt = useMemo(() => buildPrompt(workspace.base, syntax), [workspace.base, syntax]);
  const characterPrompts = useMemo(
    () => buildCharacterPrompts(workspace.characters, syntax),
    [workspace.characters, syntax],
  );

  // 各ステップの達成判定
  const stepCompleted = useMemo(() => {
    switch (step.id) {
      case 'editor-add-background':
        return workspace.base.background.some((t) => t.enabled && t.tag.toLowerCase() !== 'evening street');
      case 'editor-adjust-weight':
        return workspace.base.background.some((t) => Math.abs(t.weight - 1) > 0.01);
      case 'editor-toggle-hat':
        return workspace.characters[0]?.tags.outfit.some((t) => !t.enabled && t.tag.toLowerCase() === 'hat') ?? false;
      case 'gallery-retention':
        return galleryPracticed;
      case 'viewer-details':
        return viewerPracticed;
      case 'inpaint-mask':
        return inpaint.confirmed;
      case 'reference-v5':
        return reference.attached;
      default:
        return false;
    }
  }, [
    galleryPracticed,
    inpaint.confirmed,
    reference.attached,
    step.id,
    viewerPracticed,
    workspace.base.background,
    workspace.characters,
  ]);

  const isSettingsView = appTab === 'settings';
  const showInpaintIndicator = inpaint.confirmed && inpaint.enabled;
  const showRefIndicator = !showInpaintIndicator && reference.attached && reference.enabled;

  return (
    <div className="tutorial-shell">
      <header className="tutorial-header">
        <div className="tutorial-header-brand">
          <h1>nai-tagdeck 操作チュートリアル</h1>
          <span className="tutorial-badge">練習専用・データ保存なし</span>
        </div>
        <div className="tutorial-header-actions">
          <button type="button" className="btn btn-small" onClick={() => goToScene('edit-tags')}>
            設定済み・タグ編集から始める
          </button>
          <button
            type="button"
            className="btn btn-small"
            aria-expanded={showChapters}
            onClick={() => setShowChapters((v) => !v)}
          >
            チャプター一覧
          </button>
        </div>
      </header>

      <nav className="tutorial-phase-bar" aria-label="フェーズ切り替え">
        {TUTORIAL_PHASES.map((p) => (
          <button
            key={p.number}
            type="button"
            className={`tutorial-phase-btn${step.phase === p.number ? ' is-current' : ''}`}
            aria-current={step.phase === p.number ? 'step' : undefined}
            onClick={() => goToPhase(p.number)}
          >
            <span className="tutorial-phase-short">{p.shortTitle}</span>
          </button>
        ))}
      </nav>

      <div className="tutorial-player-bar" role="region" aria-label="チュートリアル操作バー">
        <div className="tutorial-mode-switch" role="group" aria-label="進行モード">
          <button
            type="button"
            className={`btn btn-small${mode === 'watch' ? ' btn-primary' : ''}`}
            aria-pressed={mode === 'watch'}
            onClick={() => {
              setMode('watch');
              setPaused(false);
            }}
          >
            見るだけ
          </button>
          <button
            type="button"
            className={`btn btn-small${mode === 'try' ? ' btn-primary' : ''}`}
            aria-pressed={mode === 'try'}
            onClick={() => setMode('try')}
          >
            操作してみる
          </button>
        </div>

        <div className="tutorial-nav-controls">
          <button
            type="button"
            className="btn btn-small"
            disabled={stepIndex === 0}
            onClick={() => goToStep(stepIndex - 1)}
          >
            前へ
          </button>
          {mode === 'watch' ? (
            <button
              type="button"
              className="btn btn-small"
              disabled={step.id === 'complete'}
              onClick={() => setPaused((p) => !p)}
            >
              {paused ? '再生' : '一時停止'}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-small"
              disabled={step.id === 'complete'}
              onClick={performDemoAction}
            >
              お手本を見る
            </button>
          )}
          <button
            type="button"
            className="btn btn-small"
            disabled={stepIndex === TUTORIAL_STEPS.length - 1}
            onClick={() => goToStep(stepIndex + 1)}
          >
            次へ
          </button>
        </div>
      </div>

      {showChapters && (
        <section className="card tutorial-chapters" aria-label="チャプター一覧">
          <h2 className="card-title">チャプター一覧（フェーズ 1〜4）</h2>
          <div className="tutorial-chapter-groups">
            {TUTORIAL_PHASES.map((phase) => (
              <div key={phase.number} className="tutorial-chapter-group">
                <h3 className="tutorial-chapter-group-title">{phase.title}</h3>
                <ol className="tutorial-chapter-list">
                  {TUTORIAL_CHAPTERS.filter((ch) => ch.phase === phase.number).map((ch) => (
                    <li key={ch.id}>
                      <button
                        type="button"
                        className={`tutorial-chapter-btn${ch.id === currentChapter.id ? ' is-current' : ''}`}
                        onClick={() => goToScene(ch.id)}
                      >
                        <span className="tutorial-chapter-num">{ch.number}.</span>
                        <span>
                          <strong>{ch.title}</strong>
                          <span className="tutorial-chapter-summary">{ch.summary}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 実物の nai-tagdeck を模した練習ワークベンチ */}
      <div ref={stageContainerRef} className="tutorial-app-frame">
        <div className="tutorial-mock-header" role="banner" aria-label="練習用アプリヘッダー">
          <div className="tutorial-mock-brand">
            <strong>nai-tagdeck</strong>
            <span className="tutorial-mock-env">練習ワークベンチ</span>
          </div>
          <div className="tutorial-mock-nav" role="tablist" aria-label="練習画面の切り替え">
            <button
              type="button"
              role="tab"
              aria-selected={appTab === 'editor'}
              className={`tutorial-mock-tab${appTab === 'editor' ? ' is-active' : ''}`}
              onClick={() => setAppTab('editor')}
            >
              編集
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={appTab === 'generate'}
              className={`tutorial-mock-tab${appTab === 'generate' ? ' is-active' : ''}`}
              onClick={() => setAppTab('generate')}
            >
              画像
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={appTab === 'settings'}
              className={`tutorial-mock-tab${appTab === 'settings' ? ' is-active' : ''}`}
              onClick={() => setAppTab('settings')}
            >
              <SettingsIcon />
              <span>設定</span>
            </button>
          </div>
        </div>

        {/* 操作対象の近くに表示する吹き出し（コーチマーク） */}
        <TutorialCoachPopover
          step={step}
          stepIndex={stepIndex}
          totalSteps={TUTORIAL_STEPS.length}
          chapterLabel={`フェーズ ${step.phase} · ${currentChapter.number}. ${currentChapter.title}`}
          mode={mode}
          targetId={step.targetId}
          anchorRef={stageContainerRef}
          feedback={feedback}
          stepCompleted={stepCompleted}
          onNextStep={advance}
        />

        <main className="tutorial-app-main">
          {isSettingsView ? (
            <section className="card tutorial-mock-token" aria-label="設定画面（練習用）">
              <div className="tutorial-panel-head">
                <strong>設定 → NovelAI のトークン（練習用）</strong>
                <span className="tutorial-badge">保存先には書き込みません</span>
              </div>
              <p className="hint">
                実トークンはここではなく nai-tagdeck 本体の「設定」に入力してください。ここでは練習用トークンで手順を試します。
              </p>
              <div className="token-form">
                <label className="field">
                  <span>トークン</span>
                  <input
                    type="password"
                    autoComplete="off"
                    value={tokenInput}
                    placeholder="練習用トークンのみ入力できます"
                    aria-invalid={tokenError ? true : undefined}
                    onChange={(e) => {
                      const value = e.target.value.trim();
                      if (!value) {
                        setTokenInput('');
                        setTokenError(null);
                        return;
                      }
                      if (value !== PRACTICE_TOKEN) {
                        setTokenInput('');
                        setTokenError(
                          '実トークンは練習画面には入力できません。元の nai-tagdeck タブの「設定 → NovelAI のトークン」へ直接貼り付けてください。',
                        );
                        return;
                      }
                      setTokenError(null);
                      setTokenInput(value);
                      if (step.id === 'register-paste') {
                        advance();
                      }
                    }}
                  />
                </label>
                {tokenError && (
                  <p className="form-error" role="alert">
                    {tokenError}
                  </p>
                )}
                <div className="form-actions" data-coach-target="token-paste-btn">
                  <button
                    type="button"
                    className={`btn${step.id === 'register-paste' ? ' btn-primary is-spotlight' : ''}`}
                    onClick={() => {
                      setTokenError(null);
                      setTokenInput(practiceClipboard || PRACTICE_TOKEN);
                      notify('練習用トークンを貼り付けました');
                      if (step.id === 'register-paste') advance();
                    }}
                  >
                    練習用トークンを貼り付け
                  </button>
                </div>
                <fieldset className="radio-group">
                  <legend>保存先の違い</legend>
                  <label className="radio">
                    <input
                      type="radio"
                      name="tutorial-token-storage"
                      checked={tokenStorage === 'session'}
                      onChange={() => setTokenStorage('session')}
                    />
                    このタブだけ（タブを閉じると消える・共用端末向け）
                  </label>
                  <label className="radio">
                    <input
                      type="radio"
                      name="tutorial-token-storage"
                      checked={tokenStorage === 'local'}
                      onChange={() => setTokenStorage('local')}
                    />
                    このブラウザに保存（次回も使える・自分の端末向け）
                  </label>
                </fieldset>
                <div className="form-actions" data-coach-target="token-save-btn">
                  <button
                    type="button"
                    className={`btn btn-primary${step.id === 'register-save' ? ' is-spotlight' : ''}`}
                    disabled={tokenInput.trim() !== PRACTICE_TOKEN}
                    onClick={() => {
                      if (tokenInput.trim() !== PRACTICE_TOKEN) return;
                      setSavedToken(PRACTICE_TOKEN);
                      notify('練習用トークンを保存しました（練習画面内のみ）');
                      if (step.id === 'register-save') advance();
                    }}
                  >
                    保存
                  </button>
                </div>
                {savedToken && (
                  <p className="token-status">
                    設定済み（練習） <code>{maskToken(savedToken)}</code>
                  </p>
                )}
              </div>
            </section>
          ) : (
            <div className="tutorial-workbench" data-tab={appTab}>
              {/* 左ペイン：編集（またはフェーズ 1 の導入・NovelAI トークン発行モック） */}
              <div className="tutorial-pane tutorial-pane-editor">
                {step.chapterId === 'example' ? (
                  <section className="card tutorial-example-explain" data-coach-target="workbench-overview">
                    <h3>ベースとキャラの役割・2 ペイン構成</h3>
                    <ul>
                      <li>
                        <strong>左ペイン（編集）</strong>：ベース（画面全体・背景）とキャラ（服装・ポーズ）をタグで整理
                      </li>
                      <li>
                        <strong>右ペイン（画像・生成）</strong>：生成結果・リアルタイムプロンプト・サイズと生成ボタン
                      </li>
                    </ul>
                    <div className="tutorial-scene-actions">
                      <button type="button" className="btn btn-primary" onClick={advance}>
                        トークン発行から体験する
                      </button>
                      <button type="button" className="btn" onClick={() => goToScene('edit-tags')}>
                        設定済み・タグ編集から始める
                      </button>
                    </div>
                  </section>
                ) : step.chapterId === 'issue-token' ? (
                  <section className="card tutorial-mock-nai">
                    <div className="tutorial-panel-head">
                      <strong>NovelAI アカウント設定（練習用パネル）</strong>
                      <a href={NOVELAI_URL} target="_blank" rel="noopener noreferrer" className="btn btn-small">
                        NovelAIで実際に発行
                      </a>
                    </div>
                    <p className="hint">
                      実トークンは NovelAI で発行・コピーし、nai-tagdeck 本体の設定欄へ直接貼り付けてください。この練習画面では練習用トークンだけを使います。
                    </p>
                    <div className="tutorial-nai-frame">
                      <div className="tutorial-nai-topbar">
                        <span>NovelAI（練習画面）</span>
                        <button
                          type="button"
                          data-coach-target="nai-settings-btn"
                          className={`btn btn-small${step.id === 'token-open-settings' ? ' btn-primary is-spotlight' : ''}`}
                          onClick={() => {
                            if (step.id === 'token-open-settings') advance();
                          }}
                        >
                          Settings
                        </button>
                      </div>

                      {step.id !== 'token-open-settings' && (
                        <div className="tutorial-nai-body">
                          <div className="tutorial-nai-tabs">
                            <button type="button" className="btn btn-small" disabled>
                              AI Settings
                            </button>
                            <button
                              type="button"
                              data-coach-target="nai-account-tab"
                              className={`btn btn-small${step.id === 'token-open-account' ? ' btn-primary is-spotlight' : ''}`}
                              onClick={() => {
                                if (step.id === 'token-open-account') advance();
                              }}
                            >
                              Account
                            </button>
                          </div>

                          {step.id !== 'token-open-account' && (
                            <div className="tutorial-nai-account">
                              <button
                                type="button"
                                data-coach-target="nai-get-token-btn"
                                className={`btn${step.id === 'token-get-persistent' ? ' btn-primary is-spotlight' : ''}`}
                                onClick={() => {
                                  if (step.id === 'token-get-persistent') advance();
                                }}
                              >
                                Get Persistent API Token
                              </button>

                              {step.id === 'token-overwrite' && (
                                <div className="tutorial-nai-dialog" role="group" aria-label="トークン発行の確認">
                                  <p>
                                    <strong>注意：</strong>初回でも「Overwrite（上書き）」と表示されます。すでに発行済みのトークンがある場合、再発行すると旧トークンは無効になります。
                                  </p>
                                  <button
                                    type="button"
                                    data-coach-target="nai-overwrite-btn"
                                    className="btn btn-primary is-spotlight"
                                    onClick={advance}
                                  >
                                    Overwrite
                                  </button>
                                </div>
                              )}

                              {step.id === 'token-copy' && (
                                <div className="tutorial-nai-token-box">
                                  <code>{PRACTICE_TOKEN}</code>
                                  <button
                                    type="button"
                                    data-coach-target="nai-copy-btn"
                                    className="btn btn-primary is-spotlight"
                                    onClick={() => {
                                      setPracticeClipboard(PRACTICE_TOKEN);
                                      notify('練習用トークンをコピーしました（練習画面内のみ）');
                                      advance();
                                    }}
                                  >
                                    コピー
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </section>
                ) : (
                  <TutorialTagEditor
                    stepId={step.id}
                    workspace={workspace}
                    entries={entries}
                    sampleLoaded={sampleLoaded}
                    syntax={syntax}
                    onLoadSample={handleLoadSample}
                    onDispatch={dispatch}
                    onFeedback={setFeedback}
                    onNotify={notify}
                  />
                )}
              </div>

              {/* 右ペイン：画像・詳細・応用機能・プロンプトドック・下部生成バー */}
              <div className="tutorial-pane tutorial-pane-generate">
                {step.id === 'gallery-retention' ? (
                  <TutorialGalleryRetentionPanel
                    items={galleryItems}
                    totalCount={galleryCount}
                    usedMb={galleryUsedMb}
                    evictedLabel={evictedLabel}
                    onTogglePin={handleToggleGalleryPin}
                    onDownload={handleGalleryDownload}
                    onSimulateLimit={handleSimulateLimit}
                  />
                ) : step.id === 'viewer-details' ? (
                  <TutorialViewerNsfwPanel
                    sunset={hasSunset}
                    sunsetWeight={sunsetWeight}
                    hat={hasHat}
                    basePrompt={basePrompt}
                    characterPrompt={characterPrompts[0]?.prompt ?? ''}
                    lockedSeed={lockedSeed}
                    onLockSeed={setLockedSeed}
                    onActionDone={() => setViewerPracticed(true)}
                    onFeedback={setFeedback}
                  />
                ) : step.id === 'inpaint-mask' ? (
                  <TutorialInpaintPanel
                    state={inpaint}
                    sunset={hasSunset}
                    hat={hasHat}
                    onToggleCell={handleToggleMaskCell}
                    onToolChange={(tool) => setInpaint((prev) => ({ ...prev, tool }))}
                    onUndo={handleInpaintUndo}
                    onStrengthChange={(strength) => setInpaint((prev) => ({ ...prev, strength }))}
                    onToggleAddOriginal={(addOriginalImage) =>
                      setInpaint((prev) => ({ ...prev, addOriginalImage }))
                    }
                    onConfirm={handleConfirmInpaint}
                  />
                ) : step.id === 'reference-v5' ? (
                  <TutorialReferencePanel
                    state={reference}
                    sunset={hasSunset}
                    hat={hasHat}
                    onAttach={handleAttachReference}
                    onTypeChange={handleReferenceTypeChange}
                    onStrengthChange={(strength) => setReference((prev) => ({ ...prev, strength }))}
                    onToggleEnabled={(enabled) => setReference((prev) => ({ ...prev, enabled }))}
                  />
                ) : step.id === 'complete' ? (
                  <section className="card tutorial-complete-scene" data-coach-target="complete-panel">
                    <SampleIllustration
                      sunset={hasSunset}
                      sunsetWeight={sunsetWeight}
                      hat={hasHat}
                      sizeKey={sizeKey === 'landscape' || sizeKey === 'square' ? sizeKey : 'portrait'}
                      sizeLabel={selectedPreset.label}
                    />
                    <div className="tutorial-complete-body">
                      <h3>準備完了です！</h3>
                      <p>
                        元の <strong>nai-tagdeck タブ</strong> へ戻ると、開いていた画面や編集中の内容がそのまま残っています。
                      </p>
                      {initial.from === 'token-settings' && (
                        <p className="tutorial-return-highlight">
                          トークン設定欄から開いたため、元のタブでは「NovelAI のトークン」欄が開いたままです。NovelAI でコピーした実トークンをそのまま貼り付けて保存できます。
                        </p>
                      )}
                      <div className="tutorial-scene-actions">
                        {initial.from ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={() => {
                                window.close();
                                notify('ブラウザのタブ切り替えで元の nai-tagdeck タブへ戻ってください');
                              }}
                            >
                              元の nai-tagdeck タブに戻る
                            </button>
                            <a href="../" className="btn">
                              新しく nai-tagdeck を開く
                            </a>
                          </>
                        ) : (
                          <a href="../" className="btn btn-primary">
                            nai-tagdeckで実際に生成する
                          </a>
                        )}
                        <button
                          type="button"
                          className="btn"
                          aria-expanded={showCopyGuide}
                          onClick={() => setShowCopyGuide((v) => !v)}
                        >
                          プロンプトのコピー手順を見る
                        </button>
                      </div>
                      {showCopyGuide && (
                        <div className="tutorial-copy-guide">
                          <p className="hint">
                            ベースとキャラそれぞれの「コピー」ボタンから、プロンプトを個別にコピーして NovelAI 公式画面などへ貼り付けられます。
                          </p>
                          <PromptPreview
                            basePrompt={basePrompt}
                            characterPrompts={characterPrompts}
                            syntax={syntax}
                            onSyntaxChange={handleSyntaxChange}
                            onCopy={handleCopyPrompt}
                            negativePrompt=""
                          />
                        </div>
                      )}
                    </div>
                  </section>
                ) : (
                  <section className="card tutorial-stage-preview" aria-label="生成例プレビュー">
                    <div className="tutorial-panel-head">
                      <strong>{generated ? '生成された画像（練習例）' : '完成イメージ（リアルタイム連動）'}</strong>
                      <span className="tutorial-badge">{selectedPreset.label}</span>
                    </div>
                    <SampleIllustration
                      sunset={step.chapterId === 'example' ? true : hasSunset}
                      sunsetWeight={step.chapterId === 'example' ? 1 : sunsetWeight}
                      hat={step.chapterId === 'example' ? true : hasHat}
                      sizeKey={sizeKey === 'landscape' || sizeKey === 'square' ? sizeKey : 'portrait'}
                      sizeLabel={selectedPreset.label}
                    />
                  </section>
                )}

                {/* 実物と同じ PromptPreview ドック */}
                {sampleLoaded && step.id !== 'complete' && (
                  <section className="card tutorial-dock-panel" aria-label="プロンプト確認ドック">
                    <div className="tutorial-panel-head">
                      <strong>プロンプト（リアルタイム反映）</strong>
                    </div>
                    <PromptPreview
                      basePrompt={basePrompt}
                      characterPrompts={characterPrompts}
                      syntax={syntax}
                      onSyntaxChange={handleSyntaxChange}
                      onCopy={handleCopyPrompt}
                      negativePrompt=""
                    />
                  </section>
                )}

                {/* 実物と同じ下部生成バー（SizePicker・インペイント中・精密参照 ON・生成する） */}
                <section
                  className={`card tutorial-generate-bar${step.id === 'generate-run' ? ' is-spotlight' : ''}`}
                  data-coach-target="generate-bar-box"
                  aria-label="練習用生成バー"
                >
                  {showInpaintIndicator && (
                    <div className="tutorial-bar-indicator is-inpaint" role="status">
                      <span>インペイント中（832×1216 / 強さ {inpaint.strength.toFixed(2)}）</span>
                      <div className="tutorial-bar-indicator-actions">
                        <button
                          type="button"
                          className="btn btn-small"
                          onClick={() => {
                            goToScene('inpaint');
                          }}
                        >
                          再編集へ戻る
                        </button>
                        <button
                          type="button"
                          className="btn btn-small"
                          onClick={() => {
                            setInpaint((prev) => ({ ...prev, enabled: false }));
                            setFeedback({
                              action: '下部バーからインペイントを一時 OFF にしました',
                              before: 'インペイント中（部分描き直し）',
                              after: '通常生成（マスクは保持）',
                              point: 'マスクを消さずに通常生成へ一時切り替えでき、必要なら「再編集へ戻る」からすぐ再開できます。',
                            });
                          }}
                        >
                          一時 OFF
                        </button>
                      </div>
                    </div>
                  )}

                  {showRefIndicator && (
                    <div className="tutorial-bar-indicator is-reference" role="status">
                      <span>精密参照 ON（{referenceTypeLabel(reference.type)} / +5 Anlas）</span>
                      <div className="tutorial-bar-indicator-actions">
                        <button
                          type="button"
                          className="btn btn-small"
                          onClick={() => {
                            setReference((prev) => ({ ...prev, enabled: false }));
                            setFeedback({
                              action: '下部バーから精密参照を一時 OFF にしました',
                              before: `精密参照 ON（${referenceTypeLabel(reference.type)} / +5 Anlas）`,
                              after: '精密参照 一時 OFF（0 Anlas / Opus 無料枠内）',
                              point: '参照画像を保持したまま一時 OFF にすれば、+5 Anlas を消費せず通常生成できます。',
                            });
                          }}
                        >
                          一時 OFF
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="tutorial-generate-bar-row">
                    <SizePicker
                      size={sizeKey}
                      customSize={{ width: selectedPreset.width, height: selectedPreset.height }}
                      onSizeChange={handleSizeChange}
                    />
                    <button
                      type="button"
                      className={`btn btn-primary${step.id === 'generate-run' ? ' is-spotlight' : ''}`}
                      onClick={() => {
                        setGenerated(true);
                        notify('生成例を表示しました（API 通信なし）');
                        if (step.id === 'generate-run') {
                          advance();
                        } else {
                          setFeedback({
                            action: `「生成する」を実行しました（${selectedPreset.label}）`,
                            before: '生成待機',
                            after: '練習用の生成例を表示（API 通信なし）',
                            point: '本番では現在のタグとサイズで NovelAI API へ 1 枚ずつ生成リクエストを送ります。',
                          });
                        }
                      }}
                    >
                      生成する
                    </button>
                  </div>
                  <p className="hint tutorial-bar-note">
                    ※ 練習画面のため NovelAI API への通信は行わず、事前に用意した生成例を表示します。
                  </p>
                </section>
              </div>
            </div>
          )}
        </main>
      </div>

      <Toast ref={toastRef} />
    </div>
  );
}

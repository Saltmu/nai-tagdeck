import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { GeneratedImage } from './useImages';
import type { Dictionary } from './useDictionary';
import type { PresetStore } from './usePresets';
import type { TokenState } from './useToken';
import type { TutorialSceneId } from '../lib/tutorialLinks';
import type { CoachFeedback } from '../tutorial/tutorialData';
import type { SampleIllustrationOptions } from '../tutorial/SampleIllustration';
import { buildCharacterPrompts, buildPrompt } from '../lib/prompt';
import { normalizeGeneration, resolveSize, DEFAULT_GENERATION, type GenerationSettings } from '../lib/generation';
import { normalize } from '../lib/tagText';
import { emptyWorkspace, workspaceReducer, type WorkspaceAction } from '../lib/workspace';
import type { DictEntry, WeightSyntax, Workspace } from '../types';

export type TutorialOverlayStepId =
  | 'overview'
  | 'add-tag'
  | 'adjust-weight'
  | 'toggle-off'
  | 'edit-tag'
  | 'generate'
  | 'gallery'
  | 'token-guide';

export interface TutorialOverlayStep {
  id: TutorialOverlayStepId;
  chapterTitle: string;
  title: string;
  subtitle: string;
  tryText: string;
  expectText: string;
  /** 本番 DOM 上でネオンスポットライトを当てる CSS セレクタ（優先順） */
  selectors: readonly string[];
  /** このステップで開いておくべきタブ */
  requiredTab: 'editor' | 'generate' | 'settings';
  /** このステップで自動展開しておくベースカテゴリ（閉じている場合に自動で開く） */
  ensureCategory?: string;
}

export const TUTORIAL_OVERLAY_STEPS: readonly TutorialOverlayStep[] = [
  {
    id: 'overview',
    chapterTitle: '1. 画面構成',
    title: '本番の画面そのまま体験できます',
    subtitle: '左が「タグ編集」、右が「画像・プロンプト・生成バー」です（狭い画面はタブ切替）。練習中は本番データを一切書き換えません。',
    tryText: '画面構成を見渡したら「次へ」を押して、実際のタグ追加から試してみましょう。',
    expectText: '練習用の見本タグと辞書がメモリ上に読み込まれ、安全に操作できます。',
    selectors: ['.workbench', '.app-header'],
    requiredTab: 'editor',
  },
  {
    id: 'add-tag',
    chapterTitle: '2. タグ追加',
    title: '日本語検索で「夕焼け」を追加',
    subtitle: '「背景・場所」の入力欄で日本語や英語を入力すると、辞書から候補が出ます。',
    tryText: '光っている「背景・場所」の入力欄に「夕焼け」と入力し、候補の sunset を選んで追加してください。',
    expectText: 'sunset タグが追加され、プロンプトと次回生成の絵が昼間から夕焼けに変わります。',
    selectors: [
      'section.category[data-category="background"] .tag-input',
      'input[aria-label="背景・場所にタグを追加"]',
      'section.category[data-category="background"]',
    ],
    requiredTab: 'editor',
    ensureCategory: 'background',
  },
  {
    id: 'adjust-weight',
    chapterTitle: '3. 重み調整',
    title: '＋ ボタンでタグを強調する',
    subtitle: 'よく効かせたいタグは ＋ ボタンで重みを上げられます（数値構文では 1.05::tag:: になります）。',
    tryText: '光っている「＋」ボタンを 1 回押して、タグの重みを強めてみてください。',
    expectText: '重みが上がり、プロンプトの強調記法と生成結果の夕焼けがより鮮やかになります。',
    selectors: [
      'button[aria-label="sunset を強める"]',
      'section.category[data-category="background"] button[aria-label$=" を強める"]',
      'section.category[data-category="background"] .weight-control',
    ],
    requiredTab: 'editor',
    ensureCategory: 'background',
  },
  {
    id: 'toggle-off',
    chapterTitle: '4. 一時 OFF',
    title: 'チェックを外してタグを一時 OFF にする',
    subtitle: '削除せずに試したいときはチェックボックスを外すだけで出力から除外できます。',
    tryText: '光っているタグ行のチェックボックスを押して OFF にしてみてください。',
    expectText: '行に取り消し線が付き、編集欄に残したままプロンプトから除外されます。',
    selectors: [
      'section.category[data-category="background"] .tag-row input[type="checkbox"]',
      'section.category[data-category="background"] .tag-row',
    ],
    requiredTab: 'editor',
    ensureCategory: 'background',
  },
  {
    id: 'edit-tag',
    chapterTitle: '5. 単体編集・辞書登録',
    title: '鉛筆ボタンで編集・カテゴリ移動・辞書登録',
    subtitle: 'タグ単体の編集画面から、日本語名・読みの登録やカテゴリ移動まで 1 画面で完結できます。',
    tryText: '光っている編集ボタン（鉛筆アイコン）を押して、編集パネルを開いてみてください。',
    expectText: 'タグ名・日本語名/読み・カテゴリ選択・辞書登録チェックがフラットに表示されます。',
    selectors: [
      'section.category[data-category="background"] .tag-row.is-editing',
      'section.category[data-category="background"] button[aria-label$=" を編集"]',
      'section.category[data-category="background"] .tag-row',
    ],
    requiredTab: 'editor',
    ensureCategory: 'background',
  },
  {
    id: 'generate',
    chapterTitle: '6. サイズ選択と生成',
    title: '「生成する」でサンプル画像を生成',
    subtitle: '下部バーから縦長・横長・正方形を選び、そのまま生成を実行できます（練習中は API 通信・Anlas 消費ゼロです）。',
    tryText: '光っている「生成する」ボタンを押して、今のタグ状態を反映したサンプル画像を生成してみてください。',
    expectText: '今のタグ（夕焼け・重み・帽子 ON/OFF）に応じたアニメ調イラストがギャラリーに追加されます。',
    selectors: ['.generate-bar .btn-primary', '.generate-bar'],
    requiredTab: 'editor',
  },
  {
    id: 'gallery',
    chapterTitle: '7. ギャラリーと保護',
    title: '生成画像は一時保持（30 枚 / 80 MB 上限）',
    subtitle: '生成画像はタブのメモリに一時保持され、リロードで消えます。残したい画像はピン留めやダウンロードで保護しましょう。',
    tryText: '生成された画像やピン留め・ダウンロードボタンを確認したら、「次へ」または「終了」を押してください。',
    expectText: 'チュートリアルを終了すると、あなたの本番データへそのまま戻ります。',
    selectors: ['.gallery', '.pane-generate'],
    requiredTab: 'generate',
  },
  {
    id: 'token-guide',
    chapterTitle: '8. トークン設定',
    title: 'API トークンの設定場所',
    subtitle: '実際に画像を生成するときは、設定画面に NovelAI の Persistent API Token を貼り付けます。',
    tryText: '保存先（「このタブだけ」/「このブラウザに保存」）を確認して、準備ができたら「終了」を押しましょう。',
    expectText: 'トークンは NovelAI への生成通信のヘッダーにだけ使われ、外部サーバーへは送信されません。',
    selectors: ['input[type="password"]', '.card'],
    requiredTab: 'settings',
  },
];

export function stepIndexForScene(scene?: TutorialSceneId): number {
  switch (scene) {
    case 'issue-token':
    case 'register-token':
      return TUTORIAL_OVERLAY_STEPS.findIndex((s) => s.id === 'token-guide');
    case 'edit-tags':
      return TUTORIAL_OVERLAY_STEPS.findIndex((s) => s.id === 'add-tag');
    case 'generate':
      return TUTORIAL_OVERLAY_STEPS.findIndex((s) => s.id === 'generate');
    case 'gallery-limits':
    case 'viewer-nsfw':
    case 'inpaint':
    case 'reference':
      return TUTORIAL_OVERLAY_STEPS.findIndex((s) => s.id === 'gallery');
    default:
      return 0;
  }
}

const PRACTICE_TOKEN_FALLBACK = 'pst-tutorial-sample-token-00000000';

type SampleSrcResolver = (options?: SampleIllustrationOptions) => string;

function getRequiredSampleBlob(sampleBlobs: ReadonlyMap<string, Blob>, url: string): Blob {
  const blob = sampleBlobs.get(url);
  if (!blob) {
    throw new Error('サンプル画像のデータを取得できませんでした');
  }
  return blob;
}

function createInitialSampleImages(
  resolveSrc: SampleSrcResolver,
  sampleBlobs: ReadonlyMap<string, Blob>,
): GeneratedImage[] {
  const url = resolveSrc({ sunset: false, hat: false });
  return [
    {
      id: 'tutorial-img-initial',
      url,
      blob: getRequiredSampleBlob(sampleBlobs, url),
      seed: 123456789,
      width: 832,
      height: 1216,
      prompt: 'masterpiece, best quality, 1girl, long hair, city street',
      characterPrompts: ['girl, long hair, coat'],
      negativePrompt: 'lowres, bad anatomy',
      createdAt: Date.now(),
      pinned: false,
      downloaded: false,
    },
  ];
}

function summarizeWorkspaceState(ws: Workspace) {
  const allBase = [...ws.base.background, ...ws.base.weather, ...ws.base.unclassified];
  const sunsetTag = allBase.find((t) => normalize(t.tag) === 'sunset' && t.enabled);
  const hatTag = ws.characters.flatMap((c) => c.tags.outfit).find((t) => normalize(t.tag) === 'hat' && t.enabled);
  return {
    sunset: Boolean(sunsetTag),
    sunsetWeight: sunsetTag?.weight ?? 1,
    hat: Boolean(hatTag),
  };
}

export interface StartTutorialOptions {
  scene?: TutorialSceneId;
  showList?: boolean;
}

export type TutorialLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export function useTutorialOverlay(onTabRequest: (tab: 'editor' | 'generate' | 'settings') => void) {
  const [status, setStatus] = useState<TutorialLoadStatus>('idle');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [showStepList, setShowStepList] = useState(false);
  const [feedback, setFeedback] = useState<CoachFeedback | null>(null);
  const [completedSteps, setCompletedSteps] = useState<ReadonlySet<TutorialOverlayStepId>>(() => new Set());
  const active = status !== 'idle';

  // 進行中ロードの識別子。終了や再開始の後に解決・拒否された古い Promise を破棄する。
  const loadIdRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const lastStartOptionsRef = useRef<StartTutorialOptions>({});

  // 練習専用インメモリ状態（本番データ・ストレージ・API に一切触れない）
  const sampleSrcRef = useRef<SampleSrcResolver | null>(null);
  const sampleBlobsRef = useRef<Map<string, Blob>>(new Map());
  const [workspace, rawDispatch] = useReducer(workspaceReducer, undefined, emptyWorkspace);
  const [dictEntries, setDictEntries] = useState<DictEntry[]>([]);
  const [images, setImages] = useState<GeneratedImage[]>([]);
  const [generation, setGeneration] = useState<GenerationSettings>(DEFAULT_GENERATION);
  const [practiceToken, setPracticeToken] = useState(PRACTICE_TOKEN_FALLBACK);
  const [generating, setGenerating] = useState(false);
  const [syntax, setSyntax] = useState<WeightSyntax>('numeric');
  const [characterNegative, setCharacterNegative] = useState('');

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadAbortRef.current?.abort();
      loadAbortRef.current = null;
    };
  }, []);

  const step = TUTORIAL_OVERLAY_STEPS[stepIndex] ?? TUTORIAL_OVERLAY_STEPS[0]!;

  const markCompleted = useCallback((id: TutorialOverlayStepId, nextFeedback: CoachFeedback) => {
    setFeedback(nextFeedback);
    setCompletedSteps((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const goToStep = useCallback(
    (nextIndex: number) => {
      const clamped = Math.max(0, Math.min(TUTORIAL_OVERLAY_STEPS.length - 1, nextIndex));
      const nextStep = TUTORIAL_OVERLAY_STEPS[clamped]!;
      setStepIndex(clamped);
      setFeedback(null);
      setShowStepList(false);
      onTabRequest(nextStep.requiredTab);
    },
    [onTabRequest],
  );

  const resetSandboxState = useCallback(() => {
    sampleSrcRef.current = null;
    sampleBlobsRef.current = new Map();
    rawDispatch({ type: 'replace', workspace: emptyWorkspace() });
    setDictEntries([]);
    setImages([]);
    setGeneration(DEFAULT_GENERATION);
    setPracticeToken(PRACTICE_TOKEN_FALLBACK);
    setGenerating(false);
    setSyntax('numeric');
    setCharacterNegative('');
  }, []);

  const start = useCallback(
    (options: StartTutorialOptions = {}) => {
      const requestId = ++loadIdRef.current;
      loadAbortRef.current?.abort();
      const controller = new AbortController();
      loadAbortRef.current = controller;
      lastStartOptionsRef.current = options;
      const startIdx = Math.max(0, stepIndexForScene(options.scene));
      resetSandboxState();
      setCompletedSteps(new Set());
      setFeedback(null);
      setStepIndex(startIdx);
      setShowStepList(Boolean(options.showList));
      setLoadError(null);
      setStatus('loading');
      onTabRequest(TUTORIAL_OVERLAY_STEPS[startIdx]!.requiredTab);
      // 初期バンドルへ sampleDictionary やチュートリアル画像を混ぜないよう、起動時に動的読み込みする
      void Promise.all([
        import('../tutorial/tutorialData'),
        import('../tutorial/SampleIllustration'),
      ])
        .then(async ([dataMod, imgMod]) => {
          if (!mountedRef.current || loadIdRef.current !== requestId) return;
          const sampleBlobs = new Map<string, Blob>();
          await Promise.all(
            imgMod.SAMPLE_ILLUSTRATION_URLS.map(async (url) => {
              const blob = await imgMod.fetchSampleIllustrationBlob(url, controller.signal);
              sampleBlobs.set(url, blob);
            }),
          );
          if (!mountedRef.current || loadIdRef.current !== requestId) return;
          if (loadAbortRef.current === controller) {
            loadAbortRef.current = null;
          }
          sampleSrcRef.current = imgMod.getSampleIllustrationSrc;
          sampleBlobsRef.current = sampleBlobs;
          rawDispatch({ type: 'replace', workspace: dataMod.createTutorialSampleWorkspace() });
          setDictEntries(dataMod.createTutorialDictionary());
          setImages(createInitialSampleImages(imgMod.getSampleIllustrationSrc, sampleBlobs));
          setPracticeToken(dataMod.PRACTICE_TOKEN);
          setStatus('ready');
        })
        .catch((error: unknown) => {
          if (!mountedRef.current || loadIdRef.current !== requestId) return;
          if (loadAbortRef.current === controller) {
            loadAbortRef.current = null;
          }
          setLoadError(error instanceof Error ? error.message : String(error));
          setStatus('error');
        });
    },
    [onTabRequest, resetSandboxState],
  );

  const retry = useCallback(() => {
    start(lastStartOptionsRef.current);
  }, [start]);

  const close = useCallback(() => {
    loadIdRef.current += 1;
    loadAbortRef.current?.abort();
    loadAbortRef.current = null;
    resetSandboxState();
    setLoadError(null);
    setStatus('idle');
    setShowStepList(false);
    setFeedback(null);
  }, [resetSandboxState]);

  // 本番 Editor の dispatch をラップして操作をリアルタイム検知し Before → After を出す
  const dispatch = useCallback(
    (action: WorkspaceAction) => {
      rawDispatch(action);
      if (!active) return;

      if (action.type === 'add' || action.type === 'addMany') {
        const addedTag = action.type === 'add' ? action.tag : action.items[0]?.tag ?? '';
        if (step.id === 'add-tag' && addedTag) {
          markCompleted('add-tag', {
            action: `「${addedTag}」を追加しました`,
            before: '背景・場所: 夕焼けタグなし（昼間）',
            after: `背景・場所: ${addedTag} が追加されました`,
            point: '日本語で検索しても、プロンプトには英語タグが自動で入ります。',
          });
        }
      } else if (action.type === 'setWeight') {
        if (step.id === 'adjust-weight') {
          markCompleted('adjust-weight', {
            action: `重みを ${action.weight.toFixed(2)} に変更しました`,
            before: '重み 1.00（標準）',
            after: `${action.weight.toFixed(2)}::tag::（強調出力）`,
            point: '重みを 1.05〜1.20 程度に上げると、その要素が強く反映されます。',
          });
        }
      } else if (action.type === 'toggle') {
        if (step.id === 'toggle-off') {
          markCompleted('toggle-off', {
            action: 'タグの ON / OFF を切り替えました',
            before: '出力 ON（プロンプトに含まれる）',
            after: '一時 OFF（取り消し線・出力から除外）',
            point: '消さずに残せるので、後ですぐ ON に戻して比較できます。',
          });
        }
      } else if (action.type === 'setTag' || action.type === 'moveTag') {
        if (step.id === 'edit-tag') {
          markCompleted('edit-tag', {
            action: action.type === 'moveTag' ? 'タグのカテゴリを移動しました' : 'タグ名を更新しました',
            before: '元のタグ設定',
            after: '単体編集パネルから変更を反映',
            point: '編集パネルでは「辞書にも登録・更新する」にチェックすると辞書も同時更新できます。',
          });
        }
      }
    },
    [active, markCompleted, step.id],
  );

  const notifyEditOpened = useCallback(() => {
    if (!active || step.id !== 'edit-tag') return;
    markCompleted('edit-tag', {
      action: '単体タグ編集パネルを開きました',
      before: '通常表示（チェック・重み・編集・削除）',
      after: 'フラット編集（タグ名・日本語名/読み・カテゴリ・辞書登録）',
      point: '1 画面で読みの登録・カテゴリ移動・辞書更新をまとめて行えます。',
    });
  }, [active, markCompleted, step.id]);

  const dictionary = useMemo<Dictionary>(
    () => ({
      entries: dictEntries,
      loaded: true,
      error: null,
      save: async (entry) => {
        setDictEntries((prev) => [...prev.filter((e) => e.id !== entry.id), entry]);
      },
      saveMany: async (incoming) => {
        const ids = new Set(incoming.map((e) => e.id));
        setDictEntries((prev) => [...prev.filter((e) => !ids.has(e.id)), ...incoming]);
      },
      remove: async (id) => {
        setDictEntries((prev) => prev.filter((e) => e.id !== id));
      },
      importEntries: async () => 0,
      restoreInitial: async () => {
        const requestId = loadIdRef.current;
        const { createTutorialDictionary } = await import('../tutorial/tutorialData');
        if (!mountedRef.current || loadIdRef.current !== requestId) return 0;
        const initial = createTutorialDictionary();
        setDictEntries(initial);
        return initial.length;
      },
    }),
    [dictEntries],
  );

  const presets = useMemo<PresetStore>(
    () => ({
      presets: [],
      persistence: [],
      setPresets: () => {},
      activeId: null,
      setActiveId: () => {},
    }),
    [],
  );

  const token = useMemo<TokenState>(
    () => ({
      token: practiceToken,
      storage: 'session',
      save: (next) => { setPracticeToken(next); return true; },
      clear: () => setPracticeToken(''),
    }),
    [practiceToken],
  );

  const simulateGenerate = useCallback(() => {
    const resolveSrc = sampleSrcRef.current;
    if (generating || status !== 'ready' || !resolveSrc) return;
    const { sunset, sunsetWeight, hat } = summarizeWorkspaceState(workspace);
    const imgUrl = resolveSrc({ sunset, sunsetWeight, hat });
    const blob = sampleBlobsRef.current.get(imgUrl);
    if (!blob) return;
    setGenerating(true);
    const size = resolveSize(generation);
    const basePrompt = buildPrompt(workspace.base, syntax);
    const charPrompts = buildCharacterPrompts(workspace.characters, syntax);
    const nextImg: GeneratedImage = {
      id: `tutorial-gen-${Date.now()}`,
      url: imgUrl,
      blob,
      seed: generation.seed ?? Math.floor(100000000 + Math.random() * 899999999),
      width: size.width,
      height: size.height,
      prompt: basePrompt,
      characterPrompts: charPrompts.map((c) => c.prompt),
      negativePrompt: workspace.negative.filter((t) => t.enabled).map((t) => t.tag).join(', '),
      createdAt: Date.now(),
      pinned: false,
      downloaded: false,
    };

    setImages((prev) => [nextImg, ...prev]);
    setGenerating(false);
    markCompleted('generate', {
      action: '練習用のサンプル画像を生成しました（Anlas 消費 0）',
      before: '待機中',
      after: `${size.width}×${size.height} / ${sunset ? (sunsetWeight > 1.01 ? '夕焼け強調' : '夕焼け') : '昼間'}・${hat ? '帽子あり' : '帽子なし'}`,
      point: '本番でも同じボタンから生成でき、ギャラリーの先頭に最新画像が表示されます。',
    });
    onTabRequest('generate');
  }, [generating, generation, markCompleted, onTabRequest, status, syntax, workspace]);

  const togglePinned = useCallback(
    (id: string) => {
      setImages((prev) => prev.map((img) => (img.id === id ? { ...img, pinned: !img.pinned } : img)));
      if (active && step.id === 'gallery') {
        markCompleted('gallery', {
          action: '画像のピン留めを切り替えました',
          before: '未保護（上限 30 枚 / 80 MB 超過時に古い順に破棄）',
          after: 'ピン留め済み（上限超過時の自動破棄から保護）',
          point: '気に入った画像はピン留めかダウンロードで確実に残せます。',
        });
      }
    },
    [active, markCompleted, step.id],
  );

  const removeImage = useCallback((id: string) => {
    setImages((prev) => prev.filter((img) => img.id !== id));
  }, []);

  const clearImages = useCallback(() => {
    setImages([]);
  }, []);

  const markDownloaded = useCallback((id: string) => {
    setImages((prev) => prev.map((img) => (img.id === id ? { ...img, downloaded: true } : img)));
  }, []);

  const applySeed = useCallback((seed: number) => {
    setGeneration((prev) => normalizeGeneration({ ...prev, seed }));
  }, []);

  const clearSeed = useCallback(() => {
    setGeneration((prev) => ({ ...prev, seed: null }));
  }, []);

  const cancelGenerate = useCallback(() => {
    setGenerating(false);
  }, []);

  const updateGeneration = useCallback((patch: Partial<GenerationSettings>) => {
    setGeneration((prev) => normalizeGeneration({ ...prev, ...patch }));
  }, []);

  return {
    active,
    status,
    loadError,
    step,
    stepIndex,
    totalSteps: TUTORIAL_OVERLAY_STEPS.length,
    showStepList,
    setShowStepList,
    feedback,
    stepCompleted: completedSteps.has(step.id),
    start,
    retry,
    close,
    goToStep,
    nextStep: () => goToStep(stepIndex + 1),
    prevStep: () => goToStep(stepIndex - 1),
    notifyEditOpened,
    // 練習サンドボックス用データ
    sandbox: {
      workspace,
      dispatch,
      dictionary,
      presets,
      token,
      generation,
      updateGeneration,
      applySeed,
      clearSeed,
      syntax,
      setSyntax,
      characterNegative,
      setCharacterNegative,
      images,
      generating,
      simulateGenerate,
      cancelGenerate,
      togglePinned,
      removeImage,
      clearImages,
      markDownloaded,
    },
  };
}

import type { DictEntry, Workspace } from '../types';
import { sampleDictionary } from '../lib/sampleDictionary';
import { emptyWorkspace, newCharacter, workspaceReducer } from '../lib/workspace';
import type { TutorialEntrySource, TutorialSceneId } from '../lib/tutorialLinks';

export type TutorialMode = 'watch' | 'try';

export type TutorialPhaseNumber = 1 | 2 | 3 | 4;

export type TutorialStepId =
  | 'example-overview'
  | 'token-open-settings'
  | 'token-open-account'
  | 'token-get-persistent'
  | 'token-overwrite'
  | 'token-copy'
  | 'register-paste'
  | 'register-save'
  | 'editor-load-sample'
  | 'editor-add-background'
  | 'editor-adjust-weight'
  | 'editor-toggle-hat'
  | 'generate-run'
  | 'gallery-retention'
  | 'viewer-details'
  | 'inpaint-mask'
  | 'reference-v5'
  | 'complete';

export interface TutorialPhase {
  number: TutorialPhaseNumber;
  title: string;
  shortTitle: string;
  summary: string;
  firstSceneId: TutorialSceneId;
}

export interface TutorialChapter {
  id: TutorialSceneId;
  phase: TutorialPhaseNumber;
  number: number;
  title: string;
  summary: string;
  firstStepId: TutorialStepId;
}

export interface TutorialStep {
  id: TutorialStepId;
  phase: TutorialPhaseNumber;
  chapterId: TutorialSceneId;
  targetId: string;
  title: string;
  subtitle: string;
  tryText: string;
  expectText: string;
  actionHint: string;
  autoAdvanceMs: number;
}

export interface CoachFeedback {
  action: string;
  before: string;
  after: string;
  point: string;
}

export const PRACTICE_TOKEN = 'pst-tutorial-sample-token-00000000';
export const NOVELAI_URL = 'https://novelai.net/';

export const TUTORIAL_PHASES: readonly TutorialPhase[] = [
  {
    number: 1,
    title: 'フェーズ 1：準備と画面構成',
    shortTitle: '1. 準備',
    summary: '2 ペイン構成と API トークンの発行・登録手順を確認します。',
    firstSceneId: 'example',
  },
  {
    number: 2,
    title: 'フェーズ 2：タグ編集と基本生成',
    shortTitle: '2. 編集・生成',
    summary: '日本語検索・重み調整・ON/OFF・サイズ選択から生成までを体験します。',
    firstSceneId: 'edit-tags',
  },
  {
    number: 3,
    title: 'フェーズ 3：画像の確認と詳細画面',
    shortTitle: '3. 確認・詳細',
    summary: 'メモリ一時保持・上限破棄の仕組みと、画像詳細・NSFW 検知を確認します。',
    firstSceneId: 'gallery-limits',
  },
  {
    number: 4,
    title: 'フェーズ 4：応用機能（インペイント・精密参照）',
    shortTitle: '4. 応用機能',
    summary: '部分描き直し（インペイント）と V5 精密参照の操作と注意点を学びます。',
    firstSceneId: 'inpaint',
  },
];

export const TUTORIAL_CHAPTERS: readonly TutorialChapter[] = [
  {
    id: 'example',
    phase: 1,
    number: 1,
    title: '完成例と画面構成を見る',
    summary: '夕暮れの街を歩く人物の生成例と、編集・画像の 2 ペイン構成をつかみます。',
    firstStepId: 'example-overview',
  },
  {
    id: 'issue-token',
    phase: 1,
    number: 2,
    title: 'トークンを発行する',
    summary: 'NovelAI のアカウント設定から Persistent API Token を発行してコピーする流れを体験します。',
    firstStepId: 'token-open-settings',
  },
  {
    id: 'register-token',
    phase: 1,
    number: 3,
    title: 'トークンを登録する',
    summary: 'nai-tagdeck の設定画面に練習用トークンを貼り付け、保存先を選んで保存します。',
    firstStepId: 'register-paste',
  },
  {
    id: 'edit-tags',
    phase: 2,
    number: 4,
    title: 'タグを編集する（追加・重み・OFF）',
    summary: '見本を読み込み、日本語検索からの追加・重み調整・キャラの帽子 OFF を体験します。',
    firstStepId: 'editor-load-sample',
  },
  {
    id: 'generate',
    phase: 2,
    number: 5,
    title: 'サイズを選んで生成する',
    summary: '下部生成バーのサイズピクトグラムを選び、「生成する」で生成例を表示します。',
    firstStepId: 'generate-run',
  },
  {
    id: 'gallery-limits',
    phase: 3,
    number: 6,
    title: '画像の確認と保存上限の注意点',
    summary: 'タブメモリ一時保持・最大 30 枚 / 80 MB 上限の自動破棄と、ピン留め・DL 保護を体験します。',
    firstStepId: 'gallery-retention',
  },
  {
    id: 'viewer-nsfw',
    phase: 3,
    number: 7,
    title: '画像詳細画面と NSFW 検知',
    summary: '拡大・プロンプト詳細・シード固定・比較と、2 モデルによるローカル NSFW 判定を確認します。',
    firstStepId: 'viewer-details',
  },
  {
    id: 'inpaint',
    phase: 4,
    number: 8,
    title: 'インペイント（部分描き直し）',
    summary: 'マスク塗りつぶし・強さ・元画像を残す設定と、下部バーの「インペイント中」表示を体験します。',
    firstStepId: 'inpaint-mask',
  },
  {
    id: 'reference',
    phase: 4,
    number: 9,
    title: '精密参照（V5）と完了',
    summary: '参照タイプ・強度・+5 Anlas の注意点と「精密参照 ON」バーを確認し、本体へ進みます。',
    firstStepId: 'reference-v5',
  },
];

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'example-overview',
    phase: 1,
    chapterId: 'example',
    targetId: 'workbench-overview',
    title: '完成例と 2 ペイン構成を見る',
    subtitle: '広い画面では左が「タグ編集」、右が「画像・プロンプト・生成バー」の 2 ペイン構成です（狭い画面はタブ切替）。',
    tryText: '画面構成を確認し、「トークン発行から体験する」または「設定済み・タグ編集から始める」を押しましょう。',
    expectText: '背景は「ベース」、服装や小物は「キャラ」に分けて管理する流れがつかめます。',
    actionHint: '「トークン発行から体験する」を押すか、「次へ」で進みましょう。',
    autoAdvanceMs: 4200,
  },
  {
    id: 'token-open-settings',
    phase: 1,
    chapterId: 'issue-token',
    targetId: 'nai-settings-btn',
    title: 'NovelAI で Settings を開く',
    subtitle: 'NovelAI の画面右上にある歯車アイコン「Settings」を開きます（練習用パネルです）。',
    tryText: 'ハイライトされた「Settings」を押してください。',
    expectText: 'NovelAI の設定メニューが開き、Account タブへ進めるようになります。',
    actionHint: 'ハイライトされた「Settings」を押してください。',
    autoAdvanceMs: 3200,
  },
  {
    id: 'token-open-account',
    phase: 1,
    chapterId: 'issue-token',
    targetId: 'nai-account-tab',
    title: 'Account を開く',
    subtitle: '設定メニューから「Account」タブを選びます。',
    tryText: '「Account」タブを押してください。',
    expectText: 'API トークン発行ボタン（Get Persistent API Token）が表示されます。',
    actionHint: 'ハイライトされた「Account」を押してください。',
    autoAdvanceMs: 3000,
  },
  {
    id: 'token-get-persistent',
    phase: 1,
    chapterId: 'issue-token',
    targetId: 'nai-get-token-btn',
    title: 'Get Persistent API Token を押す',
    subtitle: 'アカウント画面にある「Get Persistent API Token」を押して発行ダイアログを開きます。',
    tryText: '「Get Persistent API Token」を押してください。',
    expectText: '確認ダイアログが開き、上書き（Overwrite）の注意点が表示されます。',
    actionHint: '「Get Persistent API Token」を押してください。',
    autoAdvanceMs: 3200,
  },
  {
    id: 'token-overwrite',
    phase: 1,
    chapterId: 'issue-token',
    targetId: 'nai-overwrite-btn',
    title: '確認して Overwrite を押す',
    subtitle: '初回でも「Overwrite（上書き）」と表示されます。すでに発行済みの場合は再発行すると旧トークンが無効になります。',
    tryText: '注意点を確認して「Overwrite」を押してください。',
    expectText: '練習用トークンが発行され、コピーできる状態になります。',
    actionHint: '注意点を確認して「Overwrite」を押してください。',
    autoAdvanceMs: 4200,
  },
  {
    id: 'token-copy',
    phase: 1,
    chapterId: 'issue-token',
    targetId: 'nai-copy-btn',
    title: '発行されたトークンをコピー',
    subtitle: '発行された練習用トークンをコピーします。実トークンは NovelAI で発行して本体へ直接貼り付けます。',
    tryText: '「コピー」ボタンを押してください（システムのクリップボードは上書きしません）。',
    expectText: '練習画面内のメモリにコピーされ、設定画面への貼り付けステップへ進みます。',
    actionHint: '「コピー」ボタンを押してください。',
    autoAdvanceMs: 3200,
  },
  {
    id: 'register-paste',
    phase: 1,
    chapterId: 'register-token',
    targetId: 'token-paste-btn',
    title: '練習用トークンを貼り付ける',
    subtitle: 'nai-tagdeck の「設定」→「NovelAI のトークン」入力欄へ練習用トークンを貼り付けます。',
    tryText: '「練習用トークンを貼り付け」ボタンを押してください（実トークンは入力拒否されます）。',
    expectText: '入力欄に練習用トークンが入り、「保存」ボタンが有効になります。',
    actionHint: '「練習用トークンを貼り付け」を押すか、入力欄へ貼り付けてください。',
    autoAdvanceMs: 3200,
  },
  {
    id: 'register-save',
    phase: 1,
    chapterId: 'register-token',
    targetId: 'token-save-btn',
    title: '保存先を確認して保存する',
    subtitle: '共用端末なら「このタブだけ」、自分の端末なら「このブラウザに保存」を選び、保存を押します。',
    tryText: '保存先のラジオボタンを確認し、「保存」を押してください。',
    expectText: '練習用トークンがメモリ内に設定され、フェーズ 2（タグ編集）へ進みます。',
    actionHint: '保存先を確認して「保存」を押してください。',
    autoAdvanceMs: 3600,
  },
  {
    id: 'editor-load-sample',
    phase: 2,
    chapterId: 'edit-tags',
    targetId: 'load-sample-btn',
    title: 'タグの例と辞書を読み込む',
    subtitle: '「タグの例と辞書を読み込む」を押すと、ベースとキャラ1人分の見本タグ・日本語辞書が入ります。',
    tryText: '「タグの例と辞書を読み込む」を押してください。',
    expectText: '編集ペインにカテゴリ別のタグカードが並び、右のプロンプト欄へ即座に反映されます。',
    actionHint: '「タグの例と辞書を読み込む」を押してください。',
    autoAdvanceMs: 3400,
  },
  {
    id: 'editor-add-background',
    phase: 2,
    chapterId: 'edit-tags',
    targetId: 'tag-input-box',
    title: '日本語検索から背景タグを追加する',
    subtitle: 'ベースの上部入力欄で「夕焼け」など日本語を打ち、候補から背景タグを選びます。',
    tryText: '入力欄に「夕焼け」と入力し、候補の「sunset」を選んでください。',
    expectText: '背景カテゴリへ自動分類されて追加され、右のプロンプトと完成例イラストの空が夕焼けに変わります。',
    actionHint: '上部入力欄で「夕焼け」と入力して候補（sunset 等）を選んでください。',
    autoAdvanceMs: 3800,
  },
  {
    id: 'editor-adjust-weight',
    phase: 2,
    chapterId: 'edit-tags',
    targetId: 'weight-control-row',
    title: '重み（＋ / −）で効き目を調整する',
    subtitle: 'TagRow の「＋」「−」ボタンでタグの重みを変えると、強調記法（数値 / 波括弧）が自動で組み立てられます。',
    tryText: '背景タグ（sunset または evening street）の「＋」ボタンを押して重みを上げてみましょう。',
    expectText: 'プロンプトに `1.1::sunset::` のような強調記法が付き、イラストの夕焼け表現が強まります。',
    actionHint: 'タグ行の「＋」ボタンを押して重みを変えてみてください。',
    autoAdvanceMs: 3800,
  },
  {
    id: 'editor-toggle-hat',
    phase: 2,
    chapterId: 'edit-tags',
    targetId: 'hat-toggle-row',
    title: 'キャラタブ切替と帽子タグの OFF',
    subtitle: 'キャラ1タブの「hat」タグを OFF にします。タグは削除されず編集欄に残ったまま、プロンプトからだけ外れます。',
    tryText: 'キャラ1の衣装カテゴリにある「hat」のチェックを外して OFF にしてください。',
    expectText: 'hat は編集欄に残ったまま取り消し線になり、キャラプロンプトとイラストから帽子が消えます。',
    actionHint: 'キャラの衣装にある「hat」のチェックを外して OFF にしてください。',
    autoAdvanceMs: 3800,
  },
  {
    id: 'generate-run',
    phase: 2,
    chapterId: 'generate',
    targetId: 'generate-bar-box',
    title: 'サイズピクトグラム選択と生成実行',
    subtitle: '下部の生成バーで縦・横・正方形のピクトグラムを選び、「生成する」を押すと生成例が表示されます。',
    tryText: 'サイズアイコンを選び、「生成する」ボタンを押してください（API 通信は行いません）。',
    expectText: '選択サイズに応じた生成例がギャラリーへ追加され、フェーズ 3（画像の確認）へ進めます。',
    actionHint: 'サイズピクトグラムを確認して「生成する」を押してください。',
    autoAdvanceMs: 3400,
  },
  {
    id: 'gallery-retention',
    phase: 3,
    chapterId: 'gallery-limits',
    targetId: 'gallery-retention-panel',
    title: '画像確認と保存上限（30 枚・80 MB）の注意点',
    subtitle: '生成画像はタブのメモリに一時保持され、リロードやタブを閉じると消えます。上限到達時は古い画像から自動破棄されます。',
    tryText: '残したい画像を「ピン留め」してから、「上限到達をシミュレート（追加生成）」を押してみてください。',
    expectText: 'ピン留め済みの画像は残ったまま、未ピン留めの最も古い画像から自動破棄される仕組みを確認できます。',
    actionHint: 'ピン留めや上限シミュレートを押して履歴上限の動きを確認してください。',
    autoAdvanceMs: 4200,
  },
  {
    id: 'viewer-details',
    phase: 3,
    chapterId: 'viewer-nsfw',
    targetId: 'viewer-practice-panel',
    title: '画像詳細画面（ImageViewer）と NSFW 検知',
    subtitle: '詳細画面では拡大表示・プロンプト確認・シード固定・比較に加え、2 モデルによるブラウザ内 NSFW 判定スコアを確認できます。',
    tryText: '「NSFW 判定詳細」を開くか、「シード固定」「比較」「拡大」ボタンを操作してみてください。',
    expectText: 'nsfwjs と nsfw-detector-android の 2 モデルが画像を外へ送らずブラウザ内で判定する表示を確認できます。',
    actionHint: 'NSFW 判定パネルやシード固定・拡大ボタンを試してみてください。',
    autoAdvanceMs: 4200,
  },
  {
    id: 'inpaint-mask',
    phase: 4,
    chapterId: 'inpaint',
    targetId: 'inpaint-practice-panel',
    title: 'インペイント（部分描き直し）',
    subtitle: '描き直したい部分だけをマスクで塗り、強さ（Strength）と「元画像を残す」を調整して確定すると、下部バーに「インペイント中」が表示されます。',
    tryText: 'マスクマスをクリックして塗りつぶし、「マスクを確定」を押して下部バーの変化を確認しましょう。',
    expectText: '下部生成バーに「インペイント中」インジケーターが現れ、一時 OFF や再編集へ戻る操作ができます。',
    actionHint: 'マスクを塗って「マスクを確定」を押してください。',
    autoAdvanceMs: 4200,
  },
  {
    id: 'reference-v5',
    phase: 4,
    chapterId: 'reference',
    targetId: 'reference-practice-panel',
    title: '精密参照（V5）と Anlas の注意点',
    subtitle: '参照画像をセットし、タイプ（キャラクター／スタイル／衣装）と強度を指定します。Opus 無料枠の対象外で有効 1 枚あたり +5 Anlas 消費します。',
    tryText: '「練習用参照画像をセット」を押し、参照タイプや強度、下部バーの「精密参照 ON」を確認しましょう。',
    expectText: '下部バーに「精密参照 ON（+5 Anlas）」が表示され、一時 OFF で通常生成へ戻せることも確認できます。',
    actionHint: '「練習用参照画像をセット」を押して動作と +5 Anlas 表示を確認してください。',
    autoAdvanceMs: 4200,
  },
  {
    id: 'complete',
    phase: 4,
    chapterId: 'reference',
    targetId: 'complete-panel',
    title: 'チュートリアル完了',
    subtitle: 'お疲れさまでした！元の nai-tagdeck タブへ戻って実際に生成するか、プロンプトのコピー手順を確認できます。',
    tryText: '元の nai-tagdeck タブへ戻るか、プロンプトコピー手順を確認してください。',
    expectText: '本番タブの編集状態はそのまま残っているため、すぐ生成を始められます。',
    actionHint: '本体タブへ戻るか、下の導線から次の操作を選んでください。',
    autoAdvanceMs: 0,
  },
];

export function stepIndexByScene(scene: TutorialSceneId): number {
  const chapter = TUTORIAL_CHAPTERS.find((c) => c.id === scene);
  if (!chapter) return 0;
  const idx = TUTORIAL_STEPS.findIndex((s) => s.id === chapter.firstStepId);
  return Math.max(idx, 0);
}

export function stepIndexByPhase(phase: TutorialPhaseNumber): number {
  const found = TUTORIAL_PHASES.find((p) => p.number === phase);
  if (!found) return 0;
  return stepIndexByScene(found.firstSceneId);
}

export interface InitialTutorialLocation {
  stepIndex: number;
  showChapters: boolean;
  from: TutorialEntrySource | null;
}

export function parseTutorialLocation(search: string): InitialTutorialLocation {
  const params = new URLSearchParams(search);
  const sceneParam = params.get('scene') as TutorialSceneId | null;
  const phaseParam = params.get('phase');
  const viewParam = params.get('view');
  const fromParam = params.get('from');
  const validScene = TUTORIAL_CHAPTERS.some((c) => c.id === sceneParam) ? sceneParam : null;
  const phaseNum = phaseParam ? Number(phaseParam) : NaN;
  const validPhase =
    phaseNum === 1 || phaseNum === 2 || phaseNum === 3 || phaseNum === 4
      ? (phaseNum as TutorialPhaseNumber)
      : null;
  const from: TutorialEntrySource | null =
    fromParam === 'first-run' || fromParam === 'howto' || fromParam === 'token-settings' ? fromParam : null;

  let stepIndex = 0;
  if (validScene) {
    stepIndex = stepIndexByScene(validScene);
  } else if (validPhase) {
    stepIndex = stepIndexByPhase(validPhase);
  }

  return {
    stepIndex,
    showChapters: viewParam === 'chapters',
    from,
  };
}

/** チュートリアル専用の練習用辞書。夕焼け・街並み・帽子などの日本語検索を確実に含む（既存同名タグは上書き）。 */
export function createTutorialDictionary(): DictEntry[] {
  const now = new Date().toISOString();
  const extras: Array<[DictEntry['category'], string, string]> = [
    ['background', 'sunset', '夕焼け 夕暮れ ゆうやけ ゆうぐれ 背景'],
    ['background', 'evening street', '夕暮れの街 街並み まち 背景'],
    ['background', 'cityscape', '街並み 都市 まち 背景'],
    ['outfit', 'hat', '帽子 ぼうし'],
    ['outfit', 'coat', 'コート 上着'],
    ['pose', 'walking', '歩く あるく'],
  ];
  const overrideTags = new Set(extras.map(([, tag]) => tag.toLowerCase()));
  const base = sampleDictionary().filter((e) => !overrideTags.has(e.tag.toLowerCase()));
  const added: DictEntry[] = extras.map(([category, tag, alias], i) => ({
    id: `tutorial-dict-${tag.replace(/\s+/g, '-')}`,
    tag,
    alias,
    category,
    default_weight: 1,
    sort_order: i * 10,
    updated_at: now,
  }));
  return [...added, ...base];
}

/** チュートリアル用の見本ワークスペース（夕暮れの街を歩く人物、帽子タグあり）。 */
export function createTutorialSampleWorkspace(): Workspace {
  let workspace = emptyWorkspace();
  const character = newCharacter(0);
  character.name = 'キャラ1';
  workspace.characters = [character];
  const picks = [
    ['base', 'quality', 'very aesthetic'],
    ['base', 'quality', 'amazing quality'],
    ['base', 'subject', '1girl'],
    ['base', 'background', 'evening street'],
    [character.id, 'subject', 'girl'],
    [character.id, 'appearance', 'long hair'],
    [character.id, 'outfit', 'coat'],
    [character.id, 'outfit', 'hat'],
    [character.id, 'pose', 'walking'],
  ] as const;
  for (const [target, category, tag] of picks) {
    workspace = workspaceReducer(workspace, { type: 'add', target, category, tag });
  }
  return workspace;
}

import type { CategoryKey, PromptCategoryKey } from './lib/categories';

export type { CategoryKey, PromptCategoryKey, WorkspaceCategoryKey } from './lib/categories';

/** 辞書の1エントリ。 */
export interface DictEntry {
  id: string;
  tag: string;
  category: CategoryKey;
  /** 日本語名・よみ。空白や読点で区切って複数書ける。 */
  alias: string;
  default_weight: number;
  sort_order: number;
  updated_at: string;
}

/** 作業中プロンプトの1タグ。OFF でも消さずに残す。 */
export interface WorkTag {
  id: string;
  tag: string;
  enabled: boolean;
  /** -3〜3。マイナスは V4.5 以降の「取り除く」指定。 */
  weight: number;
}

export type TagGroups = Record<PromptCategoryKey, WorkTag[]>;

/** V4 以降のキャラクタープロンプト（char_captions の1件）。 */
/** 画像内の位置。左上を (0, 0)、右下を (1, 1) とする。 */
export interface CharacterCenter {
  x: number;
  y: number;
}

export interface Character {
  id: string;
  /** 画面上の呼び名。プロンプトには出力しない。 */
  name: string;
  enabled: boolean;
  tags: TagGroups;
  /** このキャラだけのネガティブ。未設定なら設定の共通ネガティブを使う。空文字はネガティブなし。 */
  negative?: string;
  /** 未設定なら座標を送らない。誰か一人でも指定すると、リクエスト全体で座標を有効にする。 */
  center?: CharacterCenter;
}

export interface Workspace {
  base: TagGroups;
  characters: Character[];
  /** ネガティブ（Undesired Content）。カテゴリに分けず1つの並びで持つ。 */
  negative: WorkTag[];
}

/** 'base' かキャラクターの id。 */
export type TargetId = string;

/** numeric: V4 以降の `1.2::tag::`、brace: `{tag}` / `[tag]`（1段 = 1.05 倍）。 */
export type WeightSyntax = 'numeric' | 'brace';

/** 外観テーマの選択。'system' は OS 設定に追従する。 */
export type ThemePreference = 'system' | 'light' | 'dark';

/** NSFW 判定（モデルB: nsfwjs）で使用するモデル種別。 */
export type NsfwModelId = 'MobileNetV2' | 'MobileNetV2Mid' | 'InceptionV3';

/** 画像生成の送信先プロバイダ。 */
export type GenerationProviderId = 'novelai' | 'sd-server';

/** ローカル生成（sd-server）で想定するモデル種別。 */
export type LocalPromptModel = 'sdxl' | 'anima';

export interface Settings {
  weightSyntax: WeightSyntax;
  /** キャラクタープロンプトごとのネガティブ。全体のネガティブは Workspace.negative に持つ。 */
  characterNegativePrompt: string;
  theme: ThemePreference;
  /** 画像詳細画面を開いた際に NSFW 判定を自動実行するか。 */
  nsfwCheckEnabled: boolean;
  /** NSFW 判定に使用するモデル種別。 */
  nsfwModel: NsfwModelId;
  /** 画像の生成先プロバイダ。未設定の旧データは 'novelai' へフォールバックする。 */
  generationProvider: GenerationProviderId;
  /** ローカル生成（sd-server）の接続先 URL。 */
  sdServerUrl: string;
  /** ローカル生成のモデル種別（プロンプト変換・既定サンプラー/CFG に使用）。 */
  localModel: LocalPromptModel;
}

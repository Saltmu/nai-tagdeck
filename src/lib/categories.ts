export const LEGACY_DRESS_STATE_CATEGORY = 'dress_state';

export const CATEGORIES = [
  { key: 'quality', label: '品質' },
  { key: 'style', label: '画風' },
  { key: 'subject', label: '被写体・人数・関係性' },
  { key: 'appearance', label: '外見' },
  { key: 'outfit', label: '衣装' },
  { key: 'pose', label: 'ポーズ' },
  { key: 'effect', label: 'エフェクト' },
  { key: 'composition', label: '構図' },
  { key: 'background', label: '背景・場所' },
  { key: 'weather', label: '時間・天候' },
  // ネガティブ（Undesired Content）。辞書のカテゴリとしてだけ使い、プロンプトのカテゴリには含めない。
  { key: 'negative', label: 'ネガティブ' },
] as const;

/** 辞書のカテゴリ（ネガティブを含む）。 */
export type CategoryKey = (typeof CATEGORIES)[number]['key'];

/** プロンプト（ベース・キャラクター）を組み立てるカテゴリ。 */
export type PromptCategoryKey = Exclude<CategoryKey, 'negative'> | 'unclassified';
export type WorkspaceCategoryKey = PromptCategoryKey | 'negative';

export const CATEGORY_KEYS: readonly CategoryKey[] = CATEGORIES.map((c) => c.key);

export const PROMPT_CATEGORY_KEYS: readonly PromptCategoryKey[] = [
  ...CATEGORY_KEYS.filter((k) => k !== 'negative'),
  'unclassified',
];

/** キャラクタープロンプトで編集するカテゴリ（品質・画風・エフェクト・構図・背景・天候はベース側で扱う）。 */
export const CHARACTER_CATEGORY_KEYS: readonly PromptCategoryKey[] = [
  'subject',
  'appearance',
  'outfit',
  'pose',
  'unclassified',
];

/** 編集画面で表示する集約カテゴリグループ。内部の保存・プロンプト順序は既存の内部カテゴリキーを維持する。 */
export interface EditorCategoryGroup {
  /** 開閉状態保存・data-category・代表キーとして使う内部カテゴリキー */
  id: PromptCategoryKey;
  /** 編集画面に表示する見出し */
  label: string;
  /** このグループに集約する内部カテゴリキー */
  categories: readonly PromptCategoryKey[];
  /** 辞書に一致しない新規タグを追加するときの格納先カテゴリ */
  defaultCategory: PromptCategoryKey;
}

/** ベース編集画面の 4 カテゴリ集約定義。各グループ内の categories は PROMPT_CATEGORY_KEYS の出力順と揃える。 */
export const BASE_CATEGORY_GROUPS: readonly EditorCategoryGroup[] = [
  { id: 'quality', label: '品質・画風', categories: ['quality', 'style'], defaultCategory: 'quality' },
  { id: 'subject', label: '被写体', categories: ['subject', 'appearance', 'outfit', 'pose'], defaultCategory: 'subject' },
  { id: 'composition', label: '構図・演出', categories: ['effect', 'composition'], defaultCategory: 'composition' },
  { id: 'background', label: '背景', categories: ['background', 'weather'], defaultCategory: 'background' },
];

/** キャラクター編集画面の 3 カテゴリ集約定義。 */
export const CHARACTER_CATEGORY_GROUPS: readonly EditorCategoryGroup[] = [
  { id: 'subject', label: '人物', categories: ['subject', 'appearance'], defaultCategory: 'subject' },
  { id: 'outfit', label: '衣装', categories: ['outfit'], defaultCategory: 'outfit' },
  { id: 'pose', label: 'ポーズ', categories: ['pose'], defaultCategory: 'pose' },
];

/** 未分類タグが存在するときのみ表示するグループ。 */
export const UNCLASSIFIED_CATEGORY_GROUP: EditorCategoryGroup = {
  id: 'unclassified',
  label: '未分類',
  categories: ['unclassified'],
  defaultCategory: 'unclassified',
};

export function editorCategoryGroupsFor(scope: 'base' | 'character'): readonly EditorCategoryGroup[] {
  return scope === 'base' ? BASE_CATEGORY_GROUPS : CHARACTER_CATEGORY_GROUPS;
}

export function findEditorCategoryGroup(
  scope: 'base' | 'character',
  category: PromptCategoryKey,
): EditorCategoryGroup {
  if (category === 'unclassified') return UNCLASSIFIED_CATEGORY_GROUP;
  const groups = editorCategoryGroupsFor(scope);
  return groups.find((g) => g.categories.includes(category)) ?? UNCLASSIFIED_CATEGORY_GROUP;
}

/** 編集画面の集約表示向けカテゴリ名（未分類・ネガティブはそのまま返す）。 */
export function editorGroupLabel(scope: 'base' | 'character', category: WorkspaceCategoryKey): string {
  if (category === 'negative' || category === 'unclassified') return categoryLabel(category);
  return findEditorCategoryGroup(scope, category).label;
}

export function isCategoryKey(value: unknown): value is CategoryKey {
  return typeof value === 'string' && (CATEGORY_KEYS as readonly string[]).includes(value);
}

export function categoryLabel(key: WorkspaceCategoryKey): string {
  if (key === 'unclassified') return '未分類';
  return CATEGORIES.find((c) => c.key === key)?.label ?? key;
}

export function categoryIndex(key: CategoryKey): number {
  return CATEGORY_KEYS.indexOf(key);
}

/** キー（quality）と表示名（品質）のどちらでも受け付ける。 */
export function parseCategory(value: string): CategoryKey | null {
  const v = value.trim();
  if (v === LEGACY_DRESS_STATE_CATEGORY || v === '着衣状態') return 'outfit';
  if (isCategoryKey(v)) return v;
  return CATEGORIES.find((c) => c.label === v)?.key ?? null;
}

import type { Character, PromptCategoryKey, TagGroups, TargetId, WorkTag, Workspace, WorkspaceCategoryKey } from '../types';
import {
  CHARACTER_CATEGORY_KEYS,
  LEGACY_DRESS_STATE_CATEGORY,
  PROMPT_CATEGORY_KEYS,
  findEditorCategoryGroup,
} from './categories';
import { newId, normalizeId } from './id';
import { clampWeight, parseTagList } from './prompt';
import { splitInteraction } from './interaction';
import { DEFAULT_NEGATIVE } from './novelai';
import { normalize } from './tagText';
import { MAX_CHARACTERS, MAX_ENABLED_CHARACTERS } from './characterLimits';

export { MAX_CHARACTERS, MAX_ENABLED_CHARACTERS } from './characterLimits';

export const BASE: TargetId = 'base';
/** ネガティブ欄の target（開閉状態の保存などに使う）。タグの操作は category: 'negative' で判断する。 */
export const NEGATIVE: TargetId = 'negative';

type TagAction =
  | { type: 'add'; tag: string; weight?: number; groupCategories?: readonly PromptCategoryKey[] }
  | { type: 'toggle'; id: string }
  | { type: 'setWeight'; id: string; weight: number }
  | { type: 'setTag'; id: string; tag: string }
  | { type: 'remove'; id: string }
  | { type: 'move'; id: string; delta: -1 | 1 }
  /** ドラッグで id のタグを index 番目へ動かす。 */
  | { type: 'moveTo'; id: string; index: number }
  | { type: 'setAll'; enabled: boolean }
  /** group のタグのうち tag だけを先頭に置き、ほかは外す。tag が null なら group のタグをすべて外す。 */
  | { type: 'pickOne'; group: readonly string[]; tag: string | null };

export interface AddTagItem {
  target: TargetId;
  category: WorkspaceCategoryKey;
  tag: string;
  weight?: number;
  groupCategories?: readonly PromptCategoryKey[];
}

export type WorkspaceAction =
  /** category が 'negative' のときは target によらずネガティブを操作する。 */
  | (TagAction & { target: TargetId; category: WorkspaceCategoryKey })
  | { type: 'addMany'; items: readonly AddTagItem[] }
  | { type: 'setAllCategories'; target: TargetId; categories: readonly PromptCategoryKey[]; enabled: boolean }
  | {
      type: 'setTagEnabledInCategories';
      target: TargetId;
      categories: readonly PromptCategoryKey[];
      tag: string;
      enabled: boolean;
    }
  | {
      type: 'pickOneInCategories';
      target: TargetId;
      categories: readonly PromptCategoryKey[];
      insertCategory: PromptCategoryKey;
      group: readonly string[];
      tag: string | null;
    }
  | {
      type: 'moveTag';
      fromTarget: TargetId;
      fromCategory: PromptCategoryKey;
      id: string;
      toTarget: TargetId;
      toCategory: PromptCategoryKey;
      index?: number;
      /** 集約カテゴリ内の並べ替えなど、同名の別タグが移動先にあっても消さずに保持する。 */
      preserveDuplicate?: boolean;
      /** 集約カテゴリ内のドラッグ並べ替え。連続ドラッグを Undo で 1 ステップにまとめる。 */
      drag?: boolean;
    }
  | { type: 'addCharacter' }
  | { type: 'duplicateCharacter'; id: string }
  | { type: 'removeCharacter'; id: string }
  | { type: 'renameCharacter'; id: string; name: string }
  /** null は個別指定を消し、共通のネガティブに戻す。 */
  | { type: 'setCharacterNegative'; id: string; negative: string | null }
  /** null は位置指定を消す。mergeKey が同じ連続操作は履歴で 1 ステップにまとめる。 */
  | { type: 'setCharacterCenter'; id: string; center: { x: number; y: number } | null; mergeKey?: string }
  | { type: 'toggleCharacter'; id: string }
  | { type: 'moveCharacter'; id: string; delta: -1 | 1 }
  | { type: 'replace'; workspace: Workspace }
  /** 取り消し履歴が計算した状態を、正規化し直さずそのまま入れる。 */
  | { type: 'commit'; workspace: Workspace };

export function emptyGroups(): TagGroups {
  return Object.fromEntries(PROMPT_CATEGORY_KEYS.map((k) => [k, []])) as unknown as TagGroups;
}

/** 文字列のプロンプトを作業中のタグにする（すべて ON）。 */
export function tagsFromText(text: string): WorkTag[] {
  const seen = new Set<string>();
  return parseTagList(text).flatMap(({ tag, weight }) => {
    const key = normalize(tag);
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ id: newId(), tag, enabled: true, weight }];
  });
}

/** 既定のネガティブ（公式UIの UC プリセット「heavy」）。 */
export function defaultNegativeTags(): WorkTag[] {
  return tagsFromText(DEFAULT_NEGATIVE);
}

/** タグは空で、ネガティブだけ既定値を入れた状態。 */
export function emptyWorkspace(): Workspace {
  return { base: emptyGroups(), characters: [], negative: defaultNegativeTags() };
}

export function newCharacter(index: number): Character {
  return { id: newId(), name: `キャラ${index + 1}`, enabled: true, tags: emptyGroups() };
}

/** 座標は 0〜1。範囲外は端に寄せ、小数第 2 位までにする。 */
export function normalizeCenter(raw: unknown): { x: number; y: number } | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const point = raw as Record<string, unknown>;
  if (typeof point.x !== 'number' || typeof point.y !== 'number') return undefined;
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return undefined;
  const clamp = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;
  return { x: clamp(point.x), y: clamp(point.y) };
}

// ---- 保存データの読み込み ----

function normalizeTags(list: unknown[], seenIds?: Set<string>): WorkTag[] {
  return list.flatMap((item): WorkTag[] => {
    if (!item || typeof item !== 'object') return [];
    const t = item as Record<string, unknown>;
    if (typeof t.tag !== 'string' || !t.tag.trim()) return [];
    let id = normalizeId(t.id);
    if (seenIds) {
      while (seenIds.has(id)) id = newId();
      seenIds.add(id);
    }
    return [
      {
        id,
        tag: t.tag.trim(),
        enabled: t.enabled !== false,
        weight: clampWeight(typeof t.weight === 'number' ? t.weight : 1),
      },
    ];
  });
}

function normalizeGroups(raw: unknown): TagGroups {
  const groups = emptyGroups();
  if (!raw || typeof raw !== 'object') return groups;
  const obj = raw as Record<string, unknown>;
  const seenIds = new Set<string>();
  for (const key of PROMPT_CATEGORY_KEYS) {
    const list = obj[key];
    if (Array.isArray(list)) groups[key] = normalizeTags(list, seenIds);
  }
  // 統合前のプロンプトと同じ順序になるよう、衣装の後ろに着衣状態をつなぐ。
  const dressState = obj[LEGACY_DRESS_STATE_CATEGORY];
  if (Array.isArray(dressState)) groups.outfit.push(...normalizeTags(dressState, seenIds));
  return groups;
}

/** 保存データがネガティブを持っているか（ネガティブ対応前のデータでは false）。 */
export function hasNegative(raw: unknown): boolean {
  return !!raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>).negative);
}

/**
 * 保存データを読み込むとき、壊れた値や未知のカテゴリを捨てる。
 * キャラクター対応前の形式（カテゴリ → タグの配列）はベースとして読む。
 * ネガティブ対応前のデータには fallbackNegative を入れる（省略時は既定のネガティブ）。
 */
export function normalizeWorkspace(raw: unknown, fallbackNegative?: readonly WorkTag[]): Workspace {
  const negative = () =>
    hasNegative(raw)
      ? normalizeTags((raw as { negative: unknown[] }).negative, new Set<string>())
      : fallbackNegative ? fallbackNegative.map((t) => ({ ...t })) : defaultNegativeTags();
  if (!raw || typeof raw !== 'object') return { ...emptyWorkspace(), negative: negative() };
  const obj = raw as Record<string, unknown>;
  if (!('base' in obj)) return { base: normalizeGroups(obj), characters: [], negative: negative() };

  const characters = Array.isArray(obj.characters)
    ? obj.characters.flatMap((item, i): Character[] => {
        if (!item || typeof item !== 'object') return [];
        const c = item as Record<string, unknown>;
        const center = normalizeCenter(c.center);
        return [
          {
            id: normalizeId(c.id),
            name: typeof c.name === 'string' && c.name.trim() ? c.name : `キャラ${i + 1}`,
            enabled: c.enabled !== false,
            tags: normalizeGroups(c.tags),
            ...(typeof c.negative === 'string' ? { negative: c.negative } : {}),
            ...(center ? { center } : {}),
          },
        ];
      })
    : [];
  let enabledCount = 0;
  const limited = characters.slice(0, MAX_CHARACTERS).map((character) => {
    if (!character.enabled) return character;
    enabledCount++;
    return enabledCount <= MAX_ENABLED_CHARACTERS ? character : { ...character, enabled: false };
  });
  return { base: normalizeGroups(obj.base), characters: limited, negative: negative() };
}

// ---- reducer ----

function reduceTags(tags: WorkTag[], action: TagAction): WorkTag[] {
  switch (action.type) {
    case 'add': {
      const tag = action.tag.trim();
      if (!tag) return tags;
      const key = normalize(tag);
      // 同じタグがあれば重複させず ON に戻す
      if (tags.some((t) => normalize(t.tag) === key)) {
        return tags.map((t) => (normalize(t.tag) === key ? { ...t, enabled: true } : t));
      }
      return [...tags, { id: newId(), tag, enabled: true, weight: clampWeight(action.weight ?? 1) }];
    }
    case 'toggle':
      return tags.map((t) => (t.id === action.id ? { ...t, enabled: !t.enabled } : t));
    case 'setWeight':
      return tags.map((t) => (t.id === action.id ? { ...t, weight: clampWeight(action.weight) } : t));
    case 'setTag': {
      const tag = action.tag.trim();
      if (!tag) return tags;
      const current = tags.find((t) => t.id === action.id);
      if (!current || current.tag === tag) return tags;
      const sameNormalized = normalize(current.tag) === normalize(tag);
      if (!sameNormalized && tags.some((t) => t.id !== action.id && normalize(t.tag) === normalize(tag))) return tags;
      return tags.map((t) => (t.id === action.id ? { ...t, tag } : t));
    }
    case 'remove':
      return tags.filter((t) => t.id !== action.id);
    case 'move':
      return moveItem(tags, action.id, action.delta);
    case 'moveTo': {
      const from = tags.findIndex((t) => t.id === action.id);
      const to = Math.min(Math.max(action.index, 0), tags.length - 1);
      if (from < 0 || from === to) return tags;
      const next = [...tags];
      next.splice(to, 0, next.splice(from, 1)[0]!);
      return next;
    }
    case 'setAll':
      return tags.map((t) => ({ ...t, enabled: action.enabled }));
    case 'pickOne': {
      const group = new Set(action.group.map(normalize));
      const rest = tags.filter((t) => !group.has(normalize(t.tag)));
      if (action.tag === null) return rest;
      const key = normalize(action.tag);
      const existing = tags.find((t) => normalize(t.tag) === key);
      const picked = existing ? { ...existing, enabled: true } : { id: newId(), tag: action.tag, enabled: true, weight: 1 };
      return [picked, ...rest];
    }
  }
}

function moveItem<T extends { id: string }>(items: T[], id: string, delta: -1 | 1): T[] {
  const i = items.findIndex((t) => t.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= items.length) return items;
  const next = [...items];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}

/** target / category が指すタグの並び。キャラクターがいなければ undefined。 */
export function tagsOf(state: Workspace, target: TargetId, category: WorkspaceCategoryKey): WorkTag[] | undefined {
  if (category === 'negative') return state.negative;
  if (target === BASE) return state.base[category];
  return state.characters.find((c) => c.id === target)?.tags[category];
}

function updateGroups(groups: TagGroups, category: PromptCategoryKey, action: TagAction): TagGroups {
  const before = groups[category];
  const after = reduceTags(before, action);
  return after === before ? groups : { ...groups, [category]: after };
}

/** 画面に出している呼び名。未入力のときは並び順の既定名。 */
export function displayedCharacterName(character: Pick<Character, 'name'>, index: number): string {
  return character.name.trim() || `キャラ${index + 1}`;
}

function cloneGroups(groups: TagGroups): TagGroups {
  const next = emptyGroups();
  for (const key of PROMPT_CATEGORY_KEYS) {
    next[key] = groups[key].map((tag) => ({ ...tag, id: newId() }));
  }
  return next;
}

function updateCharacter(state: Workspace, id: string, fn: (c: Character) => Character): Workspace {
  const index = state.characters.findIndex((c) => c.id === id);
  if (index < 0) return state;
  const before = state.characters[index]!;
  const after = fn(before);
  if (before === after) return state;
  const characters = [...state.characters];
  characters[index] = after;
  return { ...state, characters };
}

function allowedPromptCategories(state: Workspace, target: TargetId): readonly PromptCategoryKey[] | null {
  if (target === BASE) return PROMPT_CATEGORY_KEYS;
  return state.characters.some((c) => c.id === target) ? CHARACTER_CATEGORY_KEYS : null;
}

function moveTagBetweenGroups(
  state: Workspace,
  fromTarget: TargetId,
  fromCategory: PromptCategoryKey,
  id: string,
  toTarget: TargetId,
  toCategory: PromptCategoryKey,
  index?: number,
  preserveDuplicate = false,
): Workspace {
  if (fromTarget === toTarget && fromCategory === toCategory) return state;
  const fromKeys = allowedPromptCategories(state, fromTarget);
  const toKeys = allowedPromptCategories(state, toTarget);
  if (!fromKeys?.includes(fromCategory) || !toKeys?.includes(toCategory)) return state;

  const sourceList = tagsOf(state, fromTarget, fromCategory);
  const destList = tagsOf(state, toTarget, toCategory);
  if (!sourceList || !destList) return state;

  const tag = sourceList.find((t) => t.id === id);
  if (!tag) return state;
  if (fromTarget !== BASE && toTarget === BASE && splitInteraction(tag.tag).interaction !== null) return state;

  const key = normalize(tag.tag);
  let exists = false;
  if (!preserveDuplicate) {
    const destScope = toTarget === BASE ? 'base' : 'character';
    const destGroup = findEditorCategoryGroup(destScope, toCategory);
    const checkCategories = destGroup.categories.includes(toCategory) ? destGroup.categories : [toCategory];
    exists = checkCategories.some((cat) => {
      if (fromTarget === toTarget && cat === fromCategory) return false;
      const list = tagsOf(state, toTarget, cat);
      return list ? list.some((t) => normalize(t.tag) === key) : false;
    });
  }
  const nextSource = sourceList.filter((t) => t.id !== tag.id);
  const idCollidesInTarget =
    fromTarget !== toTarget &&
    toKeys.some((cat) => (tagsOf(state, toTarget, cat) ?? []).some((t) => t.id === tag.id));
  const movedTag = idCollidesInTarget ? { ...tag, id: newId() } : tag;
  let nextDest: WorkTag[];
  if (exists) {
    nextDest = destList;
  } else if (index !== undefined) {
    const insertAt = Math.min(Math.max(index, 0), destList.length);
    nextDest = [...destList];
    nextDest.splice(insertAt, 0, movedTag);
  } else {
    nextDest = [...destList, movedTag];
  }

  if (fromTarget === toTarget) {
    if (fromTarget === BASE) {
      return {
        ...state,
        base: { ...state.base, [fromCategory]: nextSource, [toCategory]: nextDest },
      };
    }
    return updateCharacter(state, fromTarget, (character) => ({
      ...character,
      tags: { ...character.tags, [fromCategory]: nextSource, [toCategory]: nextDest },
    }));
  }

  let next = state;
  if (fromTarget === BASE) {
    next = { ...next, base: { ...next.base, [fromCategory]: nextSource } };
  } else {
    next = updateCharacter(next, fromTarget, (character) => ({
      ...character,
      tags: { ...character.tags, [fromCategory]: nextSource },
    }));
  }
  if (toTarget === BASE) {
    next = { ...next, base: { ...next.base, [toCategory]: nextDest } };
  } else {
    next = updateCharacter(next, toTarget, (character) => ({
      ...character,
      tags: { ...character.tags, [toCategory]: nextDest },
    }));
  }
  return next;
}

function setTagEnabledAcrossGroups(
  groups: TagGroups,
  categories: readonly PromptCategoryKey[],
  tag: string,
  enabled: boolean,
): TagGroups {
  const key = normalize(tag);
  let next = groups;
  let changed = false;
  for (const cat of categories) {
    const before = groups[cat];
    if (!before.some((t) => normalize(t.tag) === key && t.enabled !== enabled)) continue;
    if (!changed) {
      next = { ...groups };
      changed = true;
    }
    next[cat] = before.map((t) => (normalize(t.tag) === key ? { ...t, enabled } : t));
  }
  return changed ? next : groups;
}

function pickOneAcrossGroups(
  groups: TagGroups,
  categories: readonly PromptCategoryKey[],
  insertCategory: PromptCategoryKey,
  group: readonly string[],
  tag: string | null,
): TagGroups {
  const targetCategories = Array.from(new Set<PromptCategoryKey>([...categories, insertCategory]));
  const groupSet = new Set(group.map(normalize));
  let picked: WorkTag | null = null;
  if (tag !== null) {
    const key = normalize(tag);
    let existing: WorkTag | undefined;
    for (const cat of targetCategories) {
      existing = groups[cat].find((t) => normalize(t.tag) === key);
      if (existing) break;
    }
    picked = existing
      ? (existing.enabled ? existing : { ...existing, enabled: true })
      : { id: newId(), tag, enabled: true, weight: 1 };
  }
  let next = groups;
  let changed = false;
  for (const cat of targetCategories) {
    const before = groups[cat];
    const rest = before.filter((t) => !groupSet.has(normalize(t.tag)));
    const after = cat === insertCategory && picked ? [picked, ...rest] : rest;
    if (after.length !== before.length || after.some((t, i) => t !== before[i])) {
      if (!changed) {
        next = { ...groups };
        changed = true;
      }
      next[cat] = after;
    }
  }
  return changed ? next : groups;
}

function addTagInGroup(
  groups: TagGroups,
  category: PromptCategoryKey,
  tag: string,
  weight: number | undefined,
  groupCategories: readonly PromptCategoryKey[],
): TagGroups {
  const trimmed = tag.trim();
  if (!trimmed) return groups;
  const key = normalize(trimmed);
  if (groupCategories.some((cat) => groups[cat].some((t) => normalize(t.tag) === key))) {
    return setTagEnabledAcrossGroups(groups, groupCategories, trimmed, true);
  }
  return updateGroups(groups, category, { type: 'add', tag: trimmed, weight });
}

function applyTagAction(
  state: Workspace,
  action: TagAction & { target: TargetId; category: WorkspaceCategoryKey },
): Workspace {
  const { target, category } = action;
  if (category === 'negative') {
    const negative = reduceTags(state.negative, action);
    return negative === state.negative ? state : { ...state, negative };
  }
  if (action.type === 'add' && action.groupCategories && action.groupCategories.length > 1) {
    const allowed = allowedPromptCategories(state, target);
    if (!allowed) return state;
    const validGroup = action.groupCategories.filter((c) => allowed.includes(c));
    if (validGroup.length > 1) {
      if (target === BASE) {
        const base = addTagInGroup(state.base, category, action.tag, action.weight, validGroup);
        return base === state.base ? state : { ...state, base };
      }
      return updateCharacter(state, target, (c) => {
        const tags = addTagInGroup(c.tags, category, action.tag, action.weight, validGroup);
        return tags === c.tags ? c : { ...c, tags };
      });
    }
  }
  if (target === BASE) {
    const base = updateGroups(state.base, category, action);
    return base === state.base ? state : { ...state, base };
  }
  return updateCharacter(state, target, (c) => {
    const tags = updateGroups(c.tags, category, action);
    return tags === c.tags ? c : { ...c, tags };
  });
}

export function workspaceReducer(state: Workspace, action: WorkspaceAction): Workspace {
  switch (action.type) {
    case 'addCharacter': {
      if (state.characters.length >= MAX_CHARACTERS) return state;
      const enabled = state.characters.filter((c) => c.enabled).length < MAX_ENABLED_CHARACTERS;
      return { ...state, characters: [...state.characters, { ...newCharacter(state.characters.length), enabled }] };
    }
    case 'duplicateCharacter': {
      if (state.characters.length >= MAX_CHARACTERS) return state;
      const index = state.characters.findIndex((c) => c.id === action.id);
      if (index < 0) return state;
      const source = state.characters[index]!;
      const enabled = source.enabled && state.characters.filter((c) => c.enabled).length < MAX_ENABLED_CHARACTERS;
      const copy: Character = {
        id: newId(),
        name: `${displayedCharacterName(source, index)}（コピー）`,
        enabled,
        tags: cloneGroups(source.tags),
        ...(source.negative !== undefined ? { negative: source.negative } : {}),
        ...(source.center ? { center: { ...source.center } } : {}),
      };
      const characters = [...state.characters];
      characters.splice(index + 1, 0, copy);
      return { ...state, characters };
    }
    case 'removeCharacter':
      return { ...state, characters: state.characters.filter((c) => c.id !== action.id) };
    case 'renameCharacter':
      return updateCharacter(state, action.id, (c) => ({ ...c, name: action.name }));
    case 'setCharacterNegative':
      return updateCharacter(state, action.id, (c) => {
        if (action.negative === null) {
          if (c.negative === undefined) return c;
          const { negative: _negative, ...rest } = c;
          return rest;
        }
        return c.negative === action.negative ? c : { ...c, negative: action.negative };
      });
    case 'setCharacterCenter':
      return updateCharacter(state, action.id, (c) => {
        if (action.center === null) {
          if (!c.center) return c;
          const { center: _center, ...rest } = c;
          return rest;
        }
        const center = normalizeCenter(action.center);
        if (!center || (c.center?.x === center.x && c.center?.y === center.y)) return c;
        return { ...c, center };
      });
    case 'toggleCharacter':
      if (state.characters.some((c) => c.id === action.id && !c.enabled) &&
          state.characters.filter((c) => c.enabled).length >= MAX_ENABLED_CHARACTERS) return state;
      return updateCharacter(state, action.id, (c) => ({ ...c, enabled: !c.enabled }));
    case 'moveCharacter':
      return { ...state, characters: moveItem(state.characters, action.id, action.delta) };
    case 'replace':
      return normalizeWorkspace(action.workspace);
    case 'commit':
      return action.workspace;
    case 'moveTag':
      return moveTagBetweenGroups(
        state,
        action.fromTarget,
        action.fromCategory,
        action.id,
        action.toTarget,
        action.toCategory,
        action.index,
        action.preserveDuplicate,
      );
    case 'setAllCategories': {
      let next = state;
      for (const category of action.categories) {
        next = applyTagAction(next, { type: 'setAll', target: action.target, category, enabled: action.enabled });
      }
      return next;
    }
    case 'setTagEnabledInCategories': {
      const allowed = allowedPromptCategories(state, action.target);
      if (!allowed) return state;
      const categories = action.categories.filter((c) => allowed.includes(c));
      if (categories.length === 0) return state;
      if (action.target === BASE) {
        const base = setTagEnabledAcrossGroups(state.base, categories, action.tag, action.enabled);
        return base === state.base ? state : { ...state, base };
      }
      return updateCharacter(state, action.target, (c) => {
        const tags = setTagEnabledAcrossGroups(c.tags, categories, action.tag, action.enabled);
        return tags === c.tags ? c : { ...c, tags };
      });
    }
    case 'pickOneInCategories': {
      const allowed = allowedPromptCategories(state, action.target);
      if (!allowed?.includes(action.insertCategory)) return state;
      const categories = action.categories.filter((c) => allowed.includes(c));
      if (action.target === BASE) {
        const base = pickOneAcrossGroups(state.base, categories, action.insertCategory, action.group, action.tag);
        return base === state.base ? state : { ...state, base };
      }
      return updateCharacter(state, action.target, (c) => {
        const tags = pickOneAcrossGroups(c.tags, categories, action.insertCategory, action.group, action.tag);
        return tags === c.tags ? c : { ...c, tags };
      });
    }
    case 'addMany': {
      let next = state;
      for (const item of action.items) {
        next = applyTagAction(next, { type: 'add', ...item });
      }
      return next;
    }
    default:
      return applyTagAction(state, action);
  }
}

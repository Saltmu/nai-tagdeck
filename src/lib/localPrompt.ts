import type { Character, LocalPromptModel, PromptCategoryKey, TagGroups, WorkTag, Workspace } from '../types';
import { CHARACTER_CATEGORY_KEYS, PROMPT_CATEGORY_KEYS } from './categories';
import { MAX_ENABLED_CHARACTERS } from './characterLimits';
import { clampWeight, formatTag, formatWeight, isNeutralWeight, parseTagList } from './prompt';

export type { LocalPromptModel };

export interface LocalPromptResult {
  prompt: string;
  negativePrompt: string;
}

export interface LocalPromptCharacterInput {
  prompt: string;
  negative?: string;
  center?: { x: number; y: number };
}

const LOCAL_PROMPT_SPECIAL_CHARS = /[\\()[\]]/g;

/**
 * stable-diffusion.cpp の `parse_prompt_attention()` で特殊扱いされる文字をエスケープする。
 */
export function escapeLocalPromptTag(tag: string): string {
  return tag.replace(LOCAL_PROMPT_SPECIAL_CHARS, '\\$&');
}

/**
 * 正の重みを持つ単一タグを SDXL / Anima 向け（`(tag:w)` 形式）へ変換する。
 * 重み 0 以下や空白のみのタグは正のプロンプトでは表現できないため空文字を返す。
 */
export function formatLocalTag(tag: string, weight: number, _model: LocalPromptModel): string {
  const trimmed = tag.trim();
  if (!trimmed) return '';
  const w = clampWeight(weight);
  if (w <= 0) return '';
  const escaped = escapeLocalPromptTag(trimmed);
  if (isNeutralWeight(w)) return escaped;
  return `(${escaped}:${formatWeight(w)})`;
}

function appendWeightedTag(
  tag: string,
  weight: number,
  model: LocalPromptModel,
  positiveOut: string[],
  movedNegativeOut: string[],
): void {
  const trimmed = tag.trim();
  if (!trimmed) return;
  const w = clampWeight(weight);
  if (w === 0) return;
  if (w < 0) {
    const moved = formatLocalTag(trimmed, Math.abs(w), model);
    if (moved) movedNegativeOut.push(moved);
    return;
  }
  const formatted = formatLocalTag(trimmed, w, model);
  if (formatted) positiveOut.push(formatted);
}

function collectEnabledTags(
  tags: readonly WorkTag[],
  model: LocalPromptModel,
  positiveOut: string[],
  movedNegativeOut: string[],
): void {
  for (const item of tags) {
    if (!item.enabled) continue;
    appendWeightedTag(item.tag, item.weight, model, positiveOut, movedNegativeOut);
  }
}

function collectGroupTags(
  groups: TagGroups,
  keys: readonly PromptCategoryKey[],
  model: LocalPromptModel,
  positiveOut: string[],
  movedNegativeOut: string[],
): void {
  for (const key of keys) {
    collectEnabledTags(groups[key] ?? [], model, positiveOut, movedNegativeOut);
  }
}

function convertNegativeString(text: string, model: LocalPromptModel): string[] {
  const out: string[] = [];
  for (const parsed of parseTagList(text)) {
    const formatted = formatLocalTag(parsed.tag, parsed.weight, model);
    if (formatted) out.push(formatted);
  }
  return out;
}

function collectEnabledCharacters(
  characters: readonly Character[],
  model: LocalPromptModel,
  positiveOut: string[],
  charNegativeOut: string[],
  movedNegativeOut: string[],
): void {
  for (const character of characters.filter((c) => c.enabled).slice(0, MAX_ENABLED_CHARACTERS)) {
    const charPositive: string[] = [];
    const charMovedNegative: string[] = [];
    collectGroupTags(character.tags, CHARACTER_CATEGORY_KEYS, model, charPositive, charMovedNegative);
    if (charPositive.length === 0 && charMovedNegative.length === 0) continue;
    positiveOut.push(...charPositive);
    movedNegativeOut.push(...charMovedNegative);
    if (character.negative) {
      charNegativeOut.push(...convertNegativeString(character.negative, model));
    }
  }
}

/**
 * ワークスペースの編集状態を変更せず、ローカル生成（SDXL / Anima）向けの単一プロンプトとネガティブへ変換する。
 * - ON のタグをカテゴリ順・配列順に連結する
 * - キャラクターは座標（center）を使わずベース末尾へ結合する
 * - 負の重みは正のプロンプトから外し、絶対値の重みでネガティブへ移す（重み 0 は出力しない）
 * - `fur dataset` の自動付与は行わない
 */
export function buildLocalPromptFromWorkspace(
  workspace: Pick<Workspace, 'base' | 'characters' | 'negative'>,
  model: LocalPromptModel,
): LocalPromptResult {
  const positiveParts: string[] = [];
  const negativeParts: string[] = [];
  const charNegativeParts: string[] = [];
  const movedNegativeParts: string[] = [];

  collectGroupTags(workspace.base, PROMPT_CATEGORY_KEYS, model, positiveParts, movedNegativeParts);
  collectEnabledCharacters(workspace.characters, model, positiveParts, charNegativeParts, movedNegativeParts);

  for (const item of workspace.negative) {
    if (!item.enabled) continue;
    const formatted = formatLocalTag(item.tag, item.weight, model);
    if (formatted) negativeParts.push(formatted);
  }
  negativeParts.push(...charNegativeParts, ...movedNegativeParts);

  return {
    prompt: positiveParts.join(', '),
    negativePrompt: negativeParts.join(', '),
  };
}

/**
 * NovelAI 記法で組み立て済みのプロンプト文字列群をローカル生成（SDXL / Anima）向けへ変換する。
 * `GenerationProviderInput` を受け取る `sd-server` アダプタ等から利用する。
 */
export function convertNovelAIPromptsToLocal(
  input: {
    prompt: string;
    negative?: string;
    characters?: readonly LocalPromptCharacterInput[];
  },
  model: LocalPromptModel,
): LocalPromptResult {
  const positiveParts: string[] = [];
  const negativeParts: string[] = [];
  const charNegativeParts: string[] = [];
  const movedNegativeParts: string[] = [];

  for (const parsed of parseTagList(input.prompt)) {
    appendWeightedTag(parsed.tag, parsed.weight, model, positiveParts, movedNegativeParts);
  }

  for (const character of input.characters ?? []) {
    const charPositive: string[] = [];
    const charMovedNegative: string[] = [];
    for (const parsed of parseTagList(character.prompt)) {
      appendWeightedTag(parsed.tag, parsed.weight, model, charPositive, charMovedNegative);
    }
    if (charPositive.length === 0 && charMovedNegative.length === 0) continue;
    positiveParts.push(...charPositive);
    movedNegativeParts.push(...charMovedNegative);
    if (character.negative) {
      charNegativeParts.push(...convertNegativeString(character.negative, model));
    }
  }

  if (input.negative) {
    negativeParts.push(...convertNegativeString(input.negative, model));
  }
  negativeParts.push(...charNegativeParts, ...movedNegativeParts);

  return {
    prompt: positiveParts.join(', '),
    negativePrompt: negativeParts.join(', '),
  };
}

const LOCAL_PROMPT_UNESCAPE_RE = /\\([\\()[\]])/g;

/** `escapeLocalPromptTag` でエスケープされた文字を元のタグ文字列へ戻す。 */
export function unescapeLocalPromptTag(tag: string): string {
  return tag.replace(LOCAL_PROMPT_UNESCAPE_RE, '$1');
}

function splitLocalPromptTokens(text: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let depth = 0;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      current += ch;
      escaped = true;
      continue;
    }
    if (ch === '(' || ch === '[') {
      depth++;
      current += ch;
      continue;
    }
    if ((ch === ')' || ch === ']') && depth > 0) {
      depth--;
      current += ch;
      continue;
    }
    if (ch === ',' && depth === 0) {
      const trimmed = current.trim();
      if (trimmed) tokens.push(trimmed);
      current = '';
      continue;
    }
    current += ch;
  }
  const tail = current.trim();
  if (tail) tokens.push(tail);
  return tokens;
}

function findUnescapedLastColon(inner: string): number {
  let escaped = false;
  let lastColon = -1;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === ':') lastColon = i;
  }
  return lastColon;
}

/**
 * ローカル生成（`parse_prompt_attention` 形式）のプロンプト文字列を、
 * 履歴取り込み（`parseTagList`）互換の NovelAI 記法へ戻す。
 */
export function localPromptToNovelAI(text: string): string {
  const tokens = splitLocalPromptTokens(text);
  const out: string[] = [];
  for (const token of tokens) {
    if (token.startsWith('(') && token.endsWith(')') && !token.endsWith('\\)')) {
      const inner = token.slice(1, -1);
      const colonIdx = findUnescapedLastColon(inner);
      if (colonIdx > 0) {
        const weightStr = inner.slice(colonIdx + 1).trim();
        if (/^[+-]?\d+(?:\.\d+)?$/.test(weightStr)) {
          const weight = Number(weightStr);
          const rawTag = unescapeLocalPromptTag(inner.slice(0, colonIdx).trim());
          if (rawTag && Number.isFinite(weight)) {
            out.push(formatTag(rawTag, clampWeight(weight), 'numeric'));
            continue;
          }
        }
      }
    }
    out.push(unescapeLocalPromptTag(token));
  }
  return out.join(', ');
}

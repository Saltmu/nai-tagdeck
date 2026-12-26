import { useCallback } from 'react';
import { newId } from '../lib/id';
import { normalize } from '../lib/tagText';
import type { CategoryKey, DictEntry } from '../types';
import type { Dictionary } from './useDictionary';

/** 単体タグ編集から辞書へ登録・更新するときの入力。 */
export interface RegisterTagDraft {
  tag: string;
  category: CategoryKey;
  alias: string;
  default_weight: number;
  /** 既存の辞書登録があり、明示的なカテゴリ変更がない場合は既存の辞書カテゴリを維持する。 */
  preserveExistingCategory?: boolean;
  /** 集約カテゴリへの移動時、既存の辞書カテゴリがこのグループ内に含まれるなら維持する。 */
  preserveCategoryWithin?: readonly CategoryKey[];
}

interface Options {
  entries: DictEntry[];
  save: Dictionary['save'];
  notify: (message: string) => void;
}

/**
 * 単体タグ編集からの辞書登録・更新と保存後通知を担う。
 */
export function useTagRegistration({ entries, save, notify }: Options) {
  /** 単体タグ編集からの辞書登録・更新（同じタグが辞書にあれば読み・既定重み・カテゴリを更新する）。 */
  const upsertFromEditor = useCallback(
    async (draft: RegisterTagDraft): Promise<string | null> => {
      const key = normalize(draft.tag);
      const existing =
        entries.find((item) => normalize(item.tag) === key && item.category === draft.category) ??
        (draft.preserveCategoryWithin
          ? entries.find(
              (item) => normalize(item.tag) === key && draft.preserveCategoryWithin!.includes(item.category),
            )
          : undefined) ??
        entries.find((item) => normalize(item.tag) === key);
      const keepExistingCategory =
        Boolean(draft.preserveExistingCategory) ||
        Boolean(existing && draft.preserveCategoryWithin?.includes(existing.category));
      const entry: DictEntry = existing
        ? {
            ...existing,
            tag: draft.tag,
            category: keepExistingCategory ? existing.category : draft.category,
            alias: draft.alias,
            default_weight: draft.default_weight,
          }
        : {
            id: newId(),
            tag: draft.tag,
            category: draft.category,
            alias: draft.alias,
            default_weight: draft.default_weight,
            sort_order: 0,
            updated_at: '',
          };
      try {
        await save(entry);
      } catch (e) {
        return `保存できませんでした: ${String(e)}`;
      }
      notify(
        existing
          ? `「${draft.tag}」の辞書情報を更新しました`
          : draft.alias
            ? `「${draft.tag}」（${draft.alias}）を辞書に登録しました`
            : `「${draft.tag}」を辞書に登録しました`,
      );
      return null;
    },
    [entries, notify, save],
  );

  return { upsertFromEditor };
}

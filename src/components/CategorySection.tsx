import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { CategoryKey, DictEntry, PromptCategoryKey, TagGroups, TargetId, WeightSyntax, WorkTag, WorkspaceCategoryKey } from '../types';
import { BASE, type WorkspaceAction } from '../lib/workspace';
import {
  BASE_CATEGORY_GROUPS,
  CHARACTER_CATEGORY_GROUPS,
  PROMPT_CATEGORY_KEYS,
  UNCLASSIFIED_CATEGORY_GROUP,
  categoryLabel,
  editorGroupLabel,
} from '../lib/categories';
import { buildCategoryPrompt, buildPrompt, isNeutralWeight, parseTagList } from '../lib/prompt';
import { useCategoryOpen } from '../hooks/useCategoryOpen';
import { useFlipList } from '../hooks/useFlipList';
import { normalize } from '../lib/tagText';
import { isTagFilterActive, buildTagAliasMap, resolveTagAliases, visibleWorkTags, type TagFilter } from '../lib/tagSearch';
import type { PromptTagCategory } from '../lib/tagClassification';
import type { RegisterTagDraft } from '../hooks/useTagRegistration';
import { TagRow, type DragStartPayload, type MoveTargetGroup } from './TagRow';
import { TagInput, type TagInputDraft } from './TagInput';
import { CheckIcon, CopyIcon, PasteIcon, SortIcon, ToggleAllIcon } from './icons';

export interface BaseCategorySuggestion {
  tag: string;
  category: PromptTagCategory;
}

interface DisplayTagItem {
  tag: WorkTag;
  category: WorkspaceCategoryKey;
}

interface DragOverlayState {
  rowKey: string;
  id: string;
  tag: WorkTag;
  aliases: readonly string[];
  width: number;
  height: number;
  left: number;
  offsetY: number;
  clientY: number;
}

interface Props {
  target: TargetId;
  /** コピー時のトーストや入力欄のラベルに使う（例: 「キャラ1 / 人物」）。 */
  scopeLabel?: string;
  category: WorkspaceCategoryKey;
  /** 単一カテゴリ表示時のタグ一覧（groupCategories 未指定時に使用）。 */
  tags: WorkTag[];
  /** 集約カテゴリ表示時：このカードに含める内部カテゴリキー一覧。 */
  groupCategories?: readonly PromptCategoryKey[];
  /** 集約カテゴリ表示時：内部カテゴリごとのタグ配列。 */
  tagsByCategory?: TagGroups;
  /** 集約カテゴリ表示時：辞書未登録タグを追加するときの格納先内部カテゴリ。 */
  defaultInsertCategory?: PromptCategoryKey;
  dispatch: Dispatch<WorkspaceAction>;
  entries: DictEntry[];
  syntax: WeightSyntax;
  isKnown: (tag: string) => boolean;
  onCopy: (text: string, label: string) => void;
  notify: (message: string) => void;
  onSaveDictionary?: (draft: RegisterTagDraft) => Promise<string | null>;
  /** 先頭に並べる択一ボタン（キャラの girl / boy / other など）。押し直すと外す。 */
  quickPicks?: readonly string[];
  /** one: 1つだけ選ぶ（先頭に置く）／ many: それぞれ付け外しする。 */
  quickPicksMode?: 'one' | 'many';
  /** カテゴリ名の代わりに出す見出し（集約カテゴリ名など）。 */
  title?: string;
  /** 入力欄にキャラ同士の動作（source# など）のボタンを出す。 */
  interactions?: boolean;
  /** 入力欄からタグを追加した直後に呼ぶ。 */
  onAdded?: (tag: string) => void;
  /** 検索語と ON だけの表示。並べ替えは絞り込み中は使わない。 */
  filter?: TagFilter;
  /** ベースの未分類タグに対する移動先候補（WorkTag.id → 正規化タグ名と候補カテゴリ）。 */
  suggestedCategories?: Readonly<Record<string, BaseCategorySuggestion>>;
  /** ベース⇔キャラ間やキャラ間でのタグ移動に使うキャラクター一覧。 */
  characters?: readonly { id: string; label: string }[];
  /** Editor から共有される正規化タグ名→エイリアス一覧の索引。 */
  aliasMap?: ReadonlyMap<string, readonly string[]>;
  /** 条件付き表示のセクション（未分類など）で親側から入力中ドラフトを保持したいときの参照。 */
  draftRef?: RefObject<TagInputDraft>;
  /** 入力欄の未確定ドラフト有無が変わったときの通知。 */
  onDraftPresenceChange?: (hasDraft: boolean) => void;
}

export const CategorySection = memo(function CategorySection({
  target,
  scopeLabel,
  category,
  tags,
  groupCategories,
  tagsByCategory,
  defaultInsertCategory,
  dispatch,
  entries,
  syntax,
  isKnown,
  onCopy,
  notify,
  onSaveDictionary,
  quickPicks,
  quickPicksMode = 'one',
  title,
  interactions,
  onAdded,
  filter,
  suggestedCategories,
  characters,
  aliasMap,
  draftRef: externalDraftRef,
  onDraftPresenceChange,
}: Props) {
  const [open, toggleOpen] = useCategoryOpen(target, category);
  const [sorting, setSorting] = useState(false);
  const [dragOverlay, setDragOverlay] = useState<DragOverlayState | null>(null);
  const isGrouped = Boolean(groupCategories && groupCategories.length > 0 && tagsByCategory);
  const memberCategories = useMemo<readonly WorkspaceCategoryKey[]>(
    () => (isGrouped && groupCategories ? groupCategories : [category]),
    [isGrouped, groupCategories, category],
  );
  const insertCategory: WorkspaceCategoryKey = defaultInsertCategory ?? (groupCategories?.[0] ?? category);
  const scope: 'base' | 'character' = target === BASE ? 'base' : 'character';

  const allItems = useMemo<DisplayTagItem[]>(() => {
    if (isGrouped && groupCategories && tagsByCategory) {
      return groupCategories.flatMap((cat) => (tagsByCategory[cat] ?? []).map((tag) => ({ tag, category: cat })));
    }
    return tags.map((tag) => ({ tag, category }));
  }, [isGrouped, groupCategories, tagsByCategory, tags, category]);

  const allTags = useMemo(() => allItems.map((item) => item.tag), [allItems]);

  const appliedFilter = filter ?? { query: '', onlyEnabled: false };
  const filtering = isTagFilterActive(appliedFilter);
  const resolvedAliasMap = useMemo(() => aliasMap ?? buildTagAliasMap(entries), [aliasMap, entries]);
  const visibleItems = useMemo<DisplayTagItem[]>(() => {
    if (!filtering) return allItems;
    const visibleSet = new Set(visibleWorkTags(allTags, appliedFilter, resolvedAliasMap));
    return allItems.filter((item) => visibleSet.has(item.tag));
  }, [filtering, allItems, allTags, appliedFilter, resolvedAliasMap]);

  const [suggesting, setSuggesting] = useState(false);
  const canSort = allItems.length > 1;

  useEffect(() => {
    if (filtering) {
      setSorting(false);
      setDragOverlay(null);
    }
  }, [filtering]);

  useEffect(() => {
    if (!open || !canSort) setDragOverlay(null);
  }, [open, canSort]);

  const listRef = useRef<HTMLUListElement>(null);
  const draggingActiveRef = useRef(false);
  draggingActiveRef.current = dragOverlay !== null;

  // Android Chrome 等では touchstart 時点で non-passive な touchmove リスナーが存在しないと
  // 後からスクロールを抑止できないため、長押し並べ替え有効時に事前登録し、ドラッグ中のみ preventDefault する。
  const canLongPress = open && canSort && !filtering && visibleItems.length > 1;
  useEffect(() => {
    const list = listRef.current;
    if (!list || !canLongPress) return;
    const onTouchMove = (ev: TouchEvent) => {
      if (draggingActiveRef.current && ev.cancelable) {
        ev.preventDefault();
      }
    };
    list.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => {
      list.removeEventListener('touchmove', onTouchMove);
    };
  }, [canLongPress]);
  const internalDraftRef = useRef<TagInputDraft>({ text: '', picked: null });
  const draftRef = externalDraftRef ?? internalDraftRef;
  const itemsRef = useRef(allItems);
  const tagsByCategoryRef = useRef(tagsByCategory);
  const aliasMapRef = useRef(resolvedAliasMap);
  useLayoutEffect(() => {
    itemsRef.current = allItems;
    tagsByCategoryRef.current = tagsByCategory;
    aliasMapRef.current = resolvedAliasMap;
  });

  // 集約グループ内で辞書に一致するタグを対応する内部カテゴリへ振り分ける索引
  const dictCategoryInGroup = useMemo(() => {
    if (!isGrouped || !groupCategories || groupCategories.length <= 1) return null;
    const allowed = new Set<string>(groupCategories);
    const map = new Map<string, PromptCategoryKey>();
    for (const entry of entries) {
      if (!allowed.has(entry.category)) continue;
      const key = normalize(entry.tag);
      if (!map.has(key)) map.set(key, entry.category as PromptCategoryKey);
    }
    return map;
  }, [isGrouped, groupCategories, entries]);

  const resolveInsertCategory = useCallback(
    (tag: string, preferred?: CategoryKey): WorkspaceCategoryKey => {
      const key = normalize(tag);
      const existing =
        itemsRef.current.find((item) => normalize(item.tag.tag) === key && !item.tag.enabled) ??
        itemsRef.current.find((item) => normalize(item.tag.tag) === key);
      if (existing) return existing.category;
      if (preferred && memberCategories.includes(preferred)) return preferred;
      if (dictCategoryInGroup) {
        const matched = dictCategoryInGroup.get(key);
        if (matched) return matched;
      }
      return insertCategory;
    },
    [memberCategories, dictCategoryInGroup, insertCategory],
  );

  const duplicateIds = useMemo(() => {
    const seen = new Set<string>();
    const dupes = new Set<string>();
    for (const item of allItems) {
      if (seen.has(item.tag.id)) dupes.add(item.tag.id);
      else seen.add(item.tag.id);
    }
    return dupes;
  }, [allItems]);

  const duplicateIdsRef = useRef(duplicateIds);
  useLayoutEffect(() => {
    duplicateIdsRef.current = duplicateIds;
  });

  const orderSignature = useMemo(
    () =>
      visibleItems
        .map(({ tag: t, category: itemCat }) => (duplicateIds.has(t.id) ? `${itemCat}:${t.id}` : t.id))
        .join('|'),
    [visibleItems, duplicateIds],
  );
  const { capture: captureFlip } = useFlipList(listRef, orderSignature, dragOverlay?.rowKey ?? null);

  const bodyId = useId();
  const label = title ?? categoryLabel(category);
  const fullLabel = scopeLabel ? `${scopeLabel} / ${label}` : label;
  const enabledTags = allTags.filter((t) => t.enabled);
  const enabledCount = enabledTags.length;
  const summarySource = filtering ? visibleItems.map((item) => item.tag) : enabledTags;
  const summaryTags = summarySource.slice(0, 2).map((t) => t.tag);
  const remainingCount = summarySource.length - summaryTags.length;
  const allOn = allTags.length > 0 && enabledCount === allTags.length;
  const sortLabel = sorting ? '完了' : '並べ替え';
  const toggleAllLabel = allOn ? '全OFF' : '全ON';

  const text = useMemo(() => {
    if (!open) return '';
    if (isGrouped && groupCategories && tagsByCategory) {
      const canonical = PROMPT_CATEGORY_KEYS.filter((k) => groupCategories.includes(k));
      return buildPrompt(tagsByCategory, syntax, canonical);
    }
    return buildCategoryPrompt(tags, syntax);
  }, [open, isGrouped, groupCategories, tagsByCategory, syntax, tags]);

  const destinations = useMemo<readonly PromptCategoryKey[] | undefined>(() => {
    if (category !== 'unclassified') return undefined;
    const groups = target === BASE ? BASE_CATEGORY_GROUPS : CHARACTER_CATEGORY_GROUPS;
    return groups.map((g) => g.defaultCategory);
  }, [category, target]);

  const formatMoveLabel = useCallback(
    (key: PromptCategoryKey) => editorGroupLabel(scope, key),
    [scope],
  );

  const moveTargets = useMemo<MoveTargetGroup[] | undefined>(() => {
    if (category === 'negative') return undefined;
    const toMoveOption = (
      optTarget: TargetId,
      g: (typeof BASE_CATEGORY_GROUPS)[number],
    ) => {
      const memberDictCats = g.categories.filter((c): c is Exclude<PromptCategoryKey, 'unclassified'> => c !== 'unclassified');
      return {
        target: optTarget,
        category: g.defaultCategory,
        label: g.label,
        ...(memberDictCats.length > 1 ? { categories: memberDictCats } : {}),
      };
    };
    const baseMoveGroups = [...BASE_CATEGORY_GROUPS, UNCLASSIFIED_CATEGORY_GROUP];
    const charMoveGroups = [...CHARACTER_CATEGORY_GROUPS, UNCLASSIFIED_CATEGORY_GROUP];
    const ownGroups = (target === BASE ? baseMoveGroups : charMoveGroups).filter(
      (g) => !memberCategories.includes(g.id),
    );
    const ownLabel = target === BASE ? 'ベース' : characters?.find((ch) => ch.id === target)?.label || scopeLabel || 'このキャラ';
    const groups: MoveTargetGroup[] = [
      {
        id: target,
        label: ownLabel,
        options: ownGroups.map((g) => toMoveOption(target, g)),
      },
    ];
    if (characters) {
      if (target !== BASE) {
        groups.push({
          id: BASE,
          label: 'ベース',
          options: baseMoveGroups.map((g) => toMoveOption(BASE, g)),
        });
      }
      for (const ch of characters) {
        if (ch.id === target) continue;
        groups.push({
          id: ch.id,
          label: ch.label,
          options: charMoveGroups.map((g) => toMoveOption(ch.id, g)),
        });
      }
    }
    return groups;
  }, [category, target, memberCategories, scopeLabel, characters]);

  const handleMoveCategory = useCallback(
    (id: string, to: PromptCategoryKey) =>
      dispatch({ type: 'moveTag', fromTarget: target, fromCategory: 'unclassified', id, toTarget: target, toCategory: to }),
    [dispatch, target],
  );

  const rowHandlersByCategory = useMemo(() => {
    const map = new Map<
      WorkspaceCategoryKey,
      {
        onToggle: (id: string) => void;
        onWeight: (id: string, weight: number) => void;
        onEdit: (id: string, nextTag: string) => string | null;
        onRemove: (id: string) => void;
        onMoveTag: (id: string, toTarget: TargetId, toCategory: PromptCategoryKey) => void;
        onMove: (id: string, delta: -1 | 1) => void;
        onDragStart: (id: string, payload: DragStartPayload) => void;
        onDrag: (id: string, clientY: number) => void;
        onDragEnd: (id: string) => void;
      }
    >();
    for (const cat of memberCategories) {
      map.set(cat, {
        onToggle: (id) => dispatch({ type: 'toggle', target, category: cat, id }),
        onWeight: (id, weight) => dispatch({ type: 'setWeight', target, category: cat, id, weight }),
        onEdit: (id, nextTag) => {
          const trimmed = nextTag.trim();
          if (!trimmed) return 'タグを入力してください';
          const currentItem = itemsRef.current.find((item) => item.category === cat && item.tag.id === id);
          const unchangedNormalized = currentItem ? normalize(currentItem.tag.tag) === normalize(trimmed) : false;
          if (
            !unchangedNormalized &&
            itemsRef.current.some(
              (other) =>
                !(other.category === cat && other.tag.id === id) && normalize(other.tag.tag) === normalize(trimmed),
            )
          ) {
            return '同じタグがこのカテゴリにあります';
          }
          if (!currentItem || currentItem.tag.tag !== trimmed) {
            dispatch({ type: 'setTag', target, category: cat, id, tag: trimmed });
          }
          return null;
        },
        onRemove: (id) => dispatch({ type: 'remove', target, category: cat, id }),
        onMoveTag: (id, toTarget, toCategory) => {
          if (cat !== 'negative') {
            dispatch({ type: 'moveTag', fromTarget: target, fromCategory: cat, id, toTarget, toCategory });
          }
        },
        onMove: (id, delta) => {
          const current = itemsRef.current;
          const from = current.findIndex((item) => item.category === cat && item.tag.id === id);
          const to = from + delta;
          if (from < 0 || to < 0 || to >= current.length) return;
          const src = current[from]!;
          const dst = current[to]!;
          if (src.category === dst.category) {
            captureFlip();
            dispatch({ type: 'move', target, category: src.category, id, delta });
            return;
          }
          if (src.category !== 'negative' && dst.category !== 'negative' && tagsByCategoryRef.current) {
            const destList = tagsByCategoryRef.current[dst.category] ?? [];
            const destIdx = destList.findIndex((t) => t.id === dst.tag.id);
            if (destIdx < 0) return;
            const insertIndex = delta > 0 ? destIdx + 1 : destIdx;
            captureFlip();
            dispatch({
              type: 'moveTag',
              fromTarget: target,
              fromCategory: src.category,
              id,
              toTarget: target,
              toCategory: dst.category,
              index: insertIndex,
              preserveDuplicate: true,
            });
          }
        },
        onDragStart: (id, { clientY, rect }) => {
          const current = itemsRef.current;
          const item =
            current.find((entry) => entry.category === cat && entry.tag.id === id) ??
            current.find((entry) => entry.tag.id === id);
          if (!item) return;
          const rowKey = duplicateIdsRef.current.has(item.tag.id) ? `${item.category}:${item.tag.id}` : item.tag.id;
          const aliases = resolveTagAliases(item.tag.tag, aliasMapRef.current) ?? [];
          draggingActiveRef.current = true;
          setDragOverlay({
            rowKey,
            id: item.tag.id,
            tag: item.tag,
            aliases,
            width: rect.width,
            height: rect.height,
            left: rect.left,
            offsetY: Math.max(0, Math.min(rect.height, clientY - rect.top)),
            clientY,
          });
        },
        onDrag: (id, clientY) => {
          setDragOverlay((prev) => (prev && prev.id === id ? { ...prev, clientY } : prev));
          const list = listRef.current;
          const rows = Array.from(list?.children ?? []).filter((el): el is HTMLElement => el instanceof HTMLElement);
          const useLayoutGeometry = list !== null && rows.length > 0 && rows[0]!.offsetHeight > 0;
          const listTop = useLayoutGeometry ? list.getBoundingClientRect().top : 0;
          const rowBounds = rows.map((row) => {
            if (useLayoutGeometry) {
              const top = listTop + row.offsetTop;
              return { top, bottom: top + row.offsetHeight };
            }
            const r = row.getBoundingClientRect();
            return { top: r.top, bottom: r.bottom };
          });
          let to = rowBounds.findIndex((b) => clientY >= b.top && clientY < b.bottom);
          if (to < 0 && rowBounds.length > 0) {
            if (clientY < rowBounds[0]!.top) to = 0;
            else if (clientY >= rowBounds[rowBounds.length - 1]!.bottom) to = rowBounds.length - 1;
          }
          const current = itemsRef.current;
          let from = current.findIndex((item) => item.category === cat && item.tag.id === id);
          if (from < 0) from = current.findIndex((item) => item.tag.id === id);
          if (to < 0 || from < 0 || to === from) return;
          const src = current[from]!;
          const dst = current[to]!;
          if (src.category === dst.category) {
            if (isGrouped && tagsByCategoryRef.current && src.category !== 'negative') {
              const catList = tagsByCategoryRef.current[src.category] ?? [];
              const catTo = catList.findIndex((t) => t.id === dst.tag.id);
              if (catTo >= 0) {
                captureFlip();
                dispatch({ type: 'moveTo', target, category: src.category, id, index: catTo });
              }
            } else {
              captureFlip();
              dispatch({ type: 'moveTo', target, category: src.category, id, index: to });
            }
            return;
          }
          if (src.category !== 'negative' && dst.category !== 'negative' && tagsByCategoryRef.current) {
            const destList = tagsByCategoryRef.current[dst.category] ?? [];
            const destIdx = destList.findIndex((t) => t.id === dst.tag.id);
            if (destIdx >= 0) {
              const insertIndex = to > from ? destIdx + 1 : destIdx;
              const nextRowKey = duplicateIdsRef.current.has(id) ? `${dst.category}:${id}` : id;
              setDragOverlay((prev) => (prev && prev.id === id ? { ...prev, rowKey: nextRowKey } : prev));
              captureFlip();
              dispatch({
                type: 'moveTag',
                fromTarget: target,
                fromCategory: src.category,
                id,
                toTarget: target,
                toCategory: dst.category,
                index: insertIndex,
                preserveDuplicate: true,
                drag: true,
              });
            }
          }
        },
        onDragEnd: (id) => {
          draggingActiveRef.current = false;
          setDragOverlay((prev) => (prev && prev.id === id ? null : prev));
        },
      });
    }
    return map;
  }, [memberCategories, dispatch, target, isGrouped, captureFlip]);
  const addGroupCategories = isGrouped && groupCategories && groupCategories.length > 1 ? groupCategories : undefined;
  const groupCategoriesForAdd = useCallback(
    (tag: string) => {
      if (!addGroupCategories) return undefined;
      const key = normalize(tag);
      return itemsRef.current.some((item) => normalize(item.tag.tag) === key) ? addGroupCategories : undefined;
    },
    [addGroupCategories],
  );
  const handleAdd = useCallback(
    (tag: string, weight: number) => {
      const dest = resolveInsertCategory(tag);
      const gc = groupCategoriesForAdd(tag);
      dispatch({ type: 'add', target, category: dest, tag, weight, ...(gc ? { groupCategories: gc } : {}) });
      onAdded?.(tag);
    },
    [dispatch, target, resolveInsertCategory, groupCategoriesForAdd, onAdded],
  );
  const handlePick = useCallback(
    (tag: string, weight: number, pickedCategory: CategoryKey) => {
      const dest = resolveInsertCategory(tag, pickedCategory);
      const gc = groupCategoriesForAdd(tag);
      dispatch({ type: 'add', target, category: dest, tag, weight, ...(gc ? { groupCategories: gc } : {}) });
      onAdded?.(tag);
    },
    [dispatch, target, resolveInsertCategory, groupCategoriesForAdd, onAdded],
  );
  const handleAddMany = useCallback(
    (items: ReadonlyArray<{ tag: string; weight: number }>) => {
      if (items.length === 0) return;
      if (items.length === 1) {
        const item = items[0]!;
        handleAdd(item.tag, item.weight);
        return;
      }
      dispatch({
        type: 'addMany',
        items: items.map(({ tag, weight }) => {
          const gc = groupCategoriesForAdd(tag);
          return {
            target,
            category: resolveInsertCategory(tag),
            tag,
            weight,
            ...(gc ? { groupCategories: gc } : {}),
          };
        }),
      });
      if (onAdded) {
        for (const { tag } of items) onAdded(tag);
      }
    },
    [dispatch, target, resolveInsertCategory, groupCategoriesForAdd, handleAdd, onAdded],
  );

  const pasteTags = async () => {
    let clipboardText: string;
    try {
      clipboardText = await navigator.clipboard.readText();
    } catch {
      notify('クリップボードを読み取れませんでした。タグ入力欄に直接貼り付けてください');
      return;
    }

    const parsed = parseTagList(clipboardText);
    if (parsed.length === 0) {
      notify('クリップボードに貼り付けられるタグがありません');
      return;
    }

    dispatch({
      type: 'addMany',
      items: parsed.map(({ tag, weight }) => {
        const gc = groupCategoriesForAdd(tag);
        return {
          target,
          category: resolveInsertCategory(tag),
          tag,
          weight,
          ...(gc ? { groupCategories: gc } : {}),
        };
      }),
    });
  };

  const toggleAll = () => {
    if (isGrouped && groupCategories && groupCategories.length > 1) {
      dispatch({ type: 'setAllCategories', target, categories: groupCategories, enabled: !allOn });
    } else {
      dispatch({ type: 'setAll', target, category, enabled: !allOn });
    }
  };

  const suggestCategories = useMemo<readonly CategoryKey[] | undefined>(() => {
    if (category === 'unclassified') return undefined;
    if (isGrouped && groupCategories) {
      const filtered = groupCategories.filter((k): k is Exclude<PromptCategoryKey, 'unclassified'> => k !== 'unclassified');
      return filtered.length > 0 ? filtered : undefined;
    }
    return undefined;
  }, [category, isGrouped, groupCategories]);

  return (
    <section className={`card category${suggesting ? ' is-suggesting' : ''}`} data-category={category}>
      <div className="card-head">
        <h3 className="card-title">
          <button
            type="button"
            className="disclosure"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => {
              if (open) setSorting(false);
              toggleOpen();
            }}
          >
            <span className="disclosure-icon" aria-hidden="true" />
            <span className="disclosure-label">{label}</span>
            {open ? (
              filtering ? (
                <span className="count">該当 {visibleItems.length}件</span>
              ) : (
                <span className="count">{enabledCount}/{allTags.length}</span>
              )
            ) : (
              <span className="collapsed-summary">
                {filtering ? (
                  <span className="count">該当 {visibleItems.length}件</span>
                ) : (
                  <span className="count">{enabledCount}件ON</span>
                )}
                {summaryTags.length > 0 && <span className="summary-tags"> · {summaryTags.join(', ')}</span>}
                {remainingCount > 0 && <span className="summary-more"> ほか{remainingCount}件</span>}
              </span>
            )}
          </button>
        </h3>
        {open && (
          <div className="head-actions">
            {(canSort || sorting) && !filtering && (
              <button
                type="button"
                className="icon-btn"
                aria-label={sortLabel}
                title={sortLabel}
                aria-pressed={sorting}
                onClick={() => setSorting((v) => !v)}
              >
                {sorting ? <CheckIcon /> : <SortIcon />}
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              aria-label={toggleAllLabel}
              title={toggleAllLabel}
              disabled={allTags.length === 0}
              onClick={toggleAll}
            >
              <ToggleAllIcon enable={!allOn} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="コピー"
              title="コピー"
              disabled={!text}
              onClick={() => onCopy(text, fullLabel)}
            >
              <CopyIcon />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="貼り付け"
              title="貼り付け"
              onClick={pasteTags}
            >
              <PasteIcon />
            </button>
          </div>
        )}
      </div>

      {open && (
        <div id={bodyId}>
          {quickPicks && (
            <div className="quick-picks" role="group" aria-label={`${fullLabel}のよく使うタグ`}>
              {quickPicks.map((pick) => {
                const matches = allItems.filter((item) => normalize(item.tag.tag) === normalize(pick));
                const enabledMatches = matches.filter((item) => item.tag.enabled);
                const on = quickPicksMode === 'one' ? matches.length > 0 : enabledMatches.length > 0;
                const promptCategories = memberCategories.filter((c): c is PromptCategoryKey => c !== 'negative');
                return (
                  <button
                    key={pick}
                    type="button"
                    className={`btn btn-small quick-pick-chip${on ? ' btn-primary' : ''}`}
                    aria-pressed={on}
                    onClick={() => {
                      if (quickPicksMode === 'one') {
                        if (isGrouped && groupCategories && groupCategories.length > 1 && insertCategory !== 'negative') {
                          dispatch({
                            type: 'pickOneInCategories',
                            target,
                            categories: groupCategories,
                            insertCategory,
                            group: quickPicks,
                            tag: on ? null : pick,
                          });
                        } else {
                          dispatch({ type: 'pickOne', target, category: insertCategory, group: quickPicks, tag: on ? null : pick });
                        }
                      } else if (matches.length > 1 && promptCategories.length > 0) {
                        dispatch({
                          type: 'setTagEnabledInCategories',
                          target,
                          categories: promptCategories,
                          tag: pick,
                          enabled: !on,
                        });
                      } else if (matches.length === 1 && on) {
                        const existingItem = matches[0]!;
                        dispatch({ type: 'remove', target, category: existingItem.category, id: existingItem.tag.id });
                      } else {
                        // 無いなら追加、OFF なら ON に戻す（add は同じタグを重複させず ON にする）
                        const targetCat = matches[0]?.category ?? resolveInsertCategory(pick);
                        dispatch({ type: 'add', target, category: targetCat, tag: pick });
                      }
                    }}
                  >
                    {pick}
                  </button>
                );
              })}
            </div>
          )}
          {filtering && allTags.length > 0 && visibleItems.length === 0 && (
            <p className="hint">該当なし</p>
          )}
          {visibleItems.length > 0 && (
            <ul className={`tag-list${dragOverlay ? ' is-reordering' : ''}`} ref={listRef}>
              {visibleItems.map(({ tag: t, category: itemCat }, i) => {
                const entry = destinations && suggestedCategories && !isKnown(t.tag)
                  ? suggestedCategories[t.id]
                  : undefined;
                const suggestedCategory = entry && entry.tag === normalize(t.tag)
                  ? entry.category
                  : undefined;
                const rowHandlers = rowHandlersByCategory.get(itemCat)!;
                const rowKey = duplicateIds.has(t.id) ? `${itemCat}:${t.id}` : t.id;
                return (
                  <TagRow
                    key={rowKey}
                    rowKey={rowKey}
                    tag={t}
                    aliases={resolveTagAliases(t.tag, resolvedAliasMap)}
                    query={appliedFilter.query}
                    sorting={sorting && canSort && !filtering}
                    canLongPressDrag={canSort && !filtering}
                    isDragSource={dragOverlay?.rowKey === rowKey}
                    canMoveUp={i > 0}
                    canMoveDown={i < visibleItems.length - 1}
                    onMove={rowHandlers.onMove}
                    onDragStart={rowHandlers.onDragStart}
                    onDrag={rowHandlers.onDrag}
                    onDragEnd={rowHandlers.onDragEnd}
                    onToggle={rowHandlers.onToggle}
                    onWeight={rowHandlers.onWeight}
                    onEdit={rowHandlers.onEdit}
                    onRemove={rowHandlers.onRemove}
                    currentCategory={itemCat}
                    currentCategoryLabel={isGrouped ? label : undefined}
                    isKnown={isKnown(t.tag)}
                    onSaveDictionary={onSaveDictionary}
                    moveDestinations={destinations}
                    formatMoveCategoryLabel={isGrouped || category === 'unclassified' ? formatMoveLabel : undefined}
                    suggestedCategory={suggestedCategory}
                    onMoveCategory={destinations ? handleMoveCategory : undefined}
                    moveTargets={moveTargets}
                    onMoveTag={moveTargets ? rowHandlers.onMoveTag : undefined}
                  />
                );
              })}
            </ul>
          )}
          {!sorting && (
            <TagInput
              category={category === 'unclassified' ? undefined : (suggestCategories ? undefined : category)}
              categories={suggestCategories}
              label={fullLabel}
              entries={entries}
              onExpandedChange={setSuggesting}
              interactions={interactions}
              draftRef={draftRef}
              onDraftPresenceChange={onDraftPresenceChange}
              onAdd={handleAdd}
              onPick={isGrouped ? handlePick : undefined}
              onAddMany={handleAddMany}
            />
          )}
        </div>
      )}
      {dragOverlay &&
        createPortal(
          <div
            className={`tag-drag-ghost${dragOverlay.tag.enabled ? '' : ' is-off'}`}
            role="presentation"
            aria-hidden="true"
            style={{
              width: `${dragOverlay.width}px`,
              minHeight: `${dragOverlay.height}px`,
              transform: `translate3d(${dragOverlay.left}px, ${dragOverlay.clientY - dragOverlay.offsetY}px, 0)`,
            }}
          >
            <div className="tag-drag-ghost-inner">
              <span className="tag-drag-ghost-grip" aria-hidden="true">
                ⋮⋮
              </span>
              <span className="tag-text-stack">
                <span className="tag-name">{dragOverlay.tag.tag}</span>
                {dragOverlay.aliases.length > 0 && (
                  <span className="tag-alias">{dragOverlay.aliases.join(' / ')}</span>
                )}
              </span>
              {!isNeutralWeight(dragOverlay.tag.weight) && (
                <span
                  className={`tag-drag-ghost-weight tabular-nums${dragOverlay.tag.weight <= 0 ? ' is-negative' : ' is-weighted'}`}
                >
                  {dragOverlay.tag.weight.toFixed(2)}
                </span>
              )}
            </div>
          </div>,
          document.body,
        )}
    </section>
  );
});

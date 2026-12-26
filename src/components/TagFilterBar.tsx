import { useId, useRef, useState } from 'react';
import { isImeComposing } from '../lib/browser';
import type { TagFilter } from '../lib/tagSearch';
import { EditorActions } from './EditorActions';
import { CloseIcon, SearchIcon } from './icons';

interface FilterControlsParams {
  filter: TagFilter;
  /** 絞り込み中の該当件数。絞り込んでいないときは null。 */
  matchCount: number | null;
  onQueryChange: (query: string) => void;
  onOnlyEnabledChange: (onlyEnabled: boolean) => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
  initialSearchOpen?: boolean;
  onSearchOpenChange?: (open: boolean) => void;
}

/**
 * 編集タブの右端へ統合する検索・表示切替ユーティリティと、展開時の検索入力欄を返す。
 * 従来の「タグ一覧」見出し行を省き、縦方向の作業領域を広く保つ。
 */
export function useTagFilterControls({
  filter,
  matchCount,
  onQueryChange,
  onOnlyEnabledChange,
  onExpandAll,
  onCollapseAll,
  initialSearchOpen = false,
  onSearchOpenChange,
}: FilterControlsParams) {
  const [searchOpen, setSearchOpen] = useState(initialSearchOpen);
  const focusOnOpenRef = useRef(false);
  const searchId = useId();
  const searchButton = useRef<HTMLButtonElement>(null);
  const searchButtonLabel = searchOpen ? 'タグ検索を閉じる' : 'タグ検索を開く';

  function openSearch() {
    focusOnOpenRef.current = true;
    setSearchOpen(true);
    onSearchOpenChange?.(true);
  }

  function closeSearch() {
    focusOnOpenRef.current = false;
    setSearchOpen(false);
    onSearchOpenChange?.(false);
    onQueryChange('');
    searchButton.current?.focus();
  }

  const actions = (
    <div className="tag-list-actions">
      <span className="tag-filter-count" aria-live="polite">
        {matchCount === null ? '' : `該当 ${matchCount}件`}
      </span>
      <button
        ref={searchButton}
        type="button"
        className="icon-btn"
        aria-label={searchButtonLabel}
        title={searchButtonLabel}
        aria-expanded={searchOpen}
        aria-controls={searchOpen ? searchId : undefined}
        onClick={searchOpen ? closeSearch : openSearch}
      >
        {searchOpen ? <CloseIcon /> : <SearchIcon />}
      </button>
      <EditorActions
        label={filter.onlyEnabled ? '表示切替（ONのみ）' : '表示切替'}
        active={filter.onlyEnabled}
        actions={[
          { label: 'ONのみ', pressed: filter.onlyEnabled, run: () => onOnlyEnabledChange(!filter.onlyEnabled) },
          { label: 'すべて開く', run: onExpandAll },
          { label: 'すべて閉じる', run: onCollapseAll },
        ]}
      />
    </div>
  );

  const searchSlot = searchOpen ? (
    <div className="tag-filter-search-row">
      <input
        id={searchId}
        type="search"
        className="tag-filter-search"
        placeholder="追加済みタグを検索"
        aria-label="タグを検索"
        value={filter.query}
        autoFocus={focusOnOpenRef.current}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !isImeComposing(event)) {
            event.preventDefault();
            closeSearch();
          }
        }}
      />
    </div>
  ) : null;

  return { actions, searchSlot };
}

/** 互換用ラッパー（単独利用が必要な場合向け）。 */
export function TagFilterBar(props: FilterControlsParams) {
  const { actions, searchSlot } = useTagFilterControls(props);
  return (
    <div className="tag-filter">
      <div className="tag-list-heading">{actions}</div>
      {searchSlot}
    </div>
  );
}

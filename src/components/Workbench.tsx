import { type MouseEvent, useRef, useState } from 'react';
import { MAX_GENERATE_RATIO, MIN_GENERATE_RATIO, useWorkbenchSplit } from '../hooks/useWorkbenchSplit';
import type { WorkbenchSession } from '../hooks/useWorkbenchSession';
import { createEditorSessionState, Editor } from './Editor';
import { Gallery } from './Gallery';
import { GenerateBar } from './GenerateBar';
import { GenerateDock, type DockTabSignal } from './GenerateDock';
import { GeneratePanel } from './GeneratePanel';
import { PromptPreview } from './PromptPreview';
import { ReferencePanel } from './ReferencePanel';

interface Props {
  tab: 'editor' | 'generate' | 'dictionary' | 'settings';
  showWorkbench: boolean;
  session: WorkbenchSession;
  dockCollapseSignal: number;
  dockOpenTabSignal: DockTabSignal;
  onCollapseDock: () => void;
}

/**
 * 左右ペイン・スプリッター・ドック・生成バーの描画を担う。
 * 通常用と練習用の切り替えは呼び出し元（useWorkbenchSession）で完了させて渡す。
 */
export function Workbench({
  tab,
  showWorkbench,
  session,
  dockCollapseSignal,
  dockOpenTabSignal,
  onCollapseDock,
}: Props) {
  const workbenchRef = useRef<HTMLDivElement>(null);
  const split = useWorkbenchSplit(workbenchRef);
  const [liveEditorState] = useState(createEditorSessionState);
  const { editor, images, prompts, generation, dock, splitterDisabled } = session;
  const isLive = session.mode === 'live';

  // 広い画面では、画像エリアをクリックしたらドックを閉じる（バーは初期表示と同じ形で残る）
  const hideDockOnImageClick = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest('.generate-console, .dock, .generate-bar, .viewer, .inpaint-dialog, .thumb-menu-wrap')) return;
    if (window.matchMedia?.('(min-width: 1100px)').matches) onCollapseDock();
  };

  return (
    <div
      ref={workbenchRef}
      className={`workbench${split.dragging ? ' is-resizing' : ''}`}
      data-tab={tab}
      hidden={!showWorkbench}
      style={split.style}
    >
      <div className="pane pane-editor">
        <Editor
          key={session.mode}
          workspace={editor.workspace}
          dispatch={editor.dispatch}
          onApplyPresetLoad={editor.onApplyPresetLoad}
          loaded={editor.loaded}
          dictionary={editor.dictionary}
          syntax={editor.syntax}
          onCopy={editor.onCopy}
          notify={editor.notify}
          presets={editor.presets}
          onPickPng={editor.onPickPng}
          onReadPng={editor.onReadPng}
          characterNegative={editor.characterNegative}
          onCharacterNegativeChange={editor.onCharacterNegativeChange}
          generation={editor.generation}
          provider={editor.provider}
          settingsReady={editor.settingsReady}
          workspaceReady={editor.workspaceReady}
          canvasSize={editor.canvasSize}
          shown={tab === 'editor'}
          persistSelection={isLive}
          sessionState={isLive ? liveEditorState : undefined}
        />
      </div>
      <div
        className="workbench-splitter"
        role="separator"
        aria-orientation="vertical"
        aria-label="編集エリアと画像エリアの幅を調整"
        aria-valuemin={Math.round(MIN_GENERATE_RATIO * 100)}
        aria-valuemax={Math.round(MAX_GENERATE_RATIO * 100)}
        aria-valuenow={split.ratioPercent}
        aria-disabled={splitterDisabled || undefined}
        tabIndex={splitterDisabled ? -1 : 0}
        title="ドラッグして幅を変更（ダブルクリックで初期幅に戻す）"
        onPointerDown={splitterDisabled ? undefined : split.onPointerDown}
        onPointerMove={splitterDisabled ? undefined : split.onPointerMove}
        onPointerUp={splitterDisabled ? undefined : split.onPointerUp}
        onPointerCancel={splitterDisabled ? undefined : split.onPointerCancel}
        onDoubleClick={splitterDisabled ? undefined : split.reset}
        onKeyDown={splitterDisabled ? undefined : split.onKeyDown}
      />
      <div className="pane pane-generate" onClick={hideDockOnImageClick}>
        <Gallery
          images={images.images}
          generating={images.generating}
          pendingSize={images.pendingSize}
          evictedCount={images.evictedCount}
          onDismissEviction={images.onDismissEviction}
          onRemove={images.onRemove}
          onClear={images.onClear}
          onUseSeed={images.onUseSeed}
          onDownloaded={images.onDownloaded}
          onTogglePin={images.onTogglePin}
          onPickPng={images.onPickPng}
          onReadPng={images.onReadPng}
          onUseAsReference={images.onUseAsReference}
          nsfwCheckEnabled={images.nsfwCheckEnabled}
          nsfwModel={images.nsfwModel}
          onInpaint={images.onInpaint}
          onOpenDisclaimer={images.onOpenDisclaimer}
        />
        {/* プロンプト・生成設定・参照画像ドックと生成バーを 1 つの統合生成コンソールとして結合する */}
        <div className="generate-console">
          <GenerateDock
            collapseSignal={dockCollapseSignal}
            openTabSignal={dockOpenTabSignal}
            referenceActive={dock.referenceActive}
            referenceCount={dock.referenceCount}
            history={dock.history}
            error={dock.error}
            onDismissError={dock.onDismissError}
            promptPanel={
              <PromptPreview
                basePrompt={prompts.basePrompt}
                characterPrompts={prompts.characterPrompts}
                syntax={prompts.syntax}
                onSyntaxChange={prompts.onSyntaxChange}
                onCopy={prompts.onCopy}
                negativePrompt={prompts.negativePrompt}
                mode={prompts.mode}
                characterNegative={prompts.characterNegative}
                provider={prompts.provider}
                localModel={prompts.localModel}
                localPrompt={prompts.localPrompt}
              />
            }
            generatePanel={
              <GeneratePanel
                generation={generation.generation}
                onGenerationChange={generation.onGenerationChange}
                token={generation.token}
                onOpenSettings={generation.onOpenSettings}
                provider={generation.provider}
                localModel={generation.localModel}
                sdServerUrl={generation.sdServerUrl}
              />
            }
            referencePanel={
              dock.referenceControls.available ? (
                <ReferencePanel
                  reference={dock.referenceControls.reference}
                  inpaint={dock.referenceControls.inpaint}
                  onStartInpaintFile={dock.referenceControls.onStartInpaintFile}
                  onResumeInpaint={dock.referenceControls.onResumeInpaint}
                  onToggleInpaintEnabled={dock.referenceControls.onToggleInpaintEnabled}
                  onDiscardInpaint={dock.referenceControls.onDiscardInpaint}
                />
              ) : dock.referenceControls.reason === 'local' ? (
                <div className="reference-unavailable" role="status">
                  <p className="hint">
                    ローカル生成（sd-server）では精密参照とインペイントは利用できません。NovelAI に切り替えると再度利用できます（保持中の参照画像やインペイント設定はそのまま残ります）。
                  </p>
                </div>
              ) : (
                <p className="hint">チュートリアル中は精密参照・インペイントの操作は無効です。</p>
              )
            }
          />
          {/* 生成ボタンとサイズは、編集タブでも常に下部に置くバーへ移した */}
          <GenerateBar
            generation={generation.generation}
            onGenerationChange={generation.onGenerationChange}
            generator={generation.generator}
            token={generation.token}
            blocker={generation.blocker}
            onGenerate={generation.onGenerate}
            provider={generation.provider}
            anlas={generation.anlas}
            referenceCount={generation.referenceCount}
            activeReferences={generation.activeReferences}
            onDisableReference={generation.onDisableReference}
            onOpenReferenceTab={generation.onOpenReferenceTab}
            inpaintSession={generation.inpaintSession}
            onResumeInpaint={generation.onResumeInpaint}
            onDisableInpaint={generation.onDisableInpaint}
          />
        </div>
      </div>
    </div>
  );
}

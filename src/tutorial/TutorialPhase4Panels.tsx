import { PRECISE_REFERENCE_TYPES, referenceTypeLabel } from '../lib/referenceImage';
import type { PreciseReferenceType } from '../lib/novelai';
import { SampleIllustration } from './SampleIllustration';

export interface PracticeInpaintState {
  maskCells: boolean[];
  history: boolean[][];
  tool: 'brush' | 'eraser';
  strength: number;
  addOriginalImage: boolean;
  confirmed: boolean;
  enabled: boolean;
}

export interface PracticeReferenceState {
  attached: boolean;
  enabled: boolean;
  type: PreciseReferenceType;
  strength: number;
}

interface InpaintProps {
  state: PracticeInpaintState;
  sunset: boolean;
  hat: boolean;
  onToggleCell: (index: number) => void;
  onToolChange: (tool: 'brush' | 'eraser') => void;
  onUndo: () => void;
  onStrengthChange: (strength: number) => void;
  onToggleAddOriginal: (next: boolean) => void;
  onConfirm: () => void;
}

const CELL_LABELS = [
  '左上（空）',
  '中央上（空）',
  '右上（夕日）',
  '左中（街並み）',
  '中央（人物・コート）',
  '右中（街並み）',
  '左下（歩道）',
  '中央下（脚）',
  '右下（歩道）',
] as const;

export function TutorialInpaintPanel({
  state,
  sunset,
  hat,
  onToggleCell,
  onToolChange,
  onUndo,
  onStrengthChange,
  onToggleAddOriginal,
  onConfirm,
}: InpaintProps) {
  const paintedCount = state.maskCells.filter(Boolean).length;

  return (
    <section
      className="card tutorial-practice-card"
      data-coach-target="inpaint-practice-panel"
      aria-label="インペイントの練習"
    >
      <div className="tutorial-panel-head">
        <strong>インペイント（部分描き直し・練習）</strong>
        <span className="tutorial-badge">マスク済み {paintedCount} / 9 領域</span>
      </div>

      <div className="tutorial-inpaint-layout">
        <div className="tutorial-inpaint-canvas-wrap">
          <SampleIllustration sunset={sunset} hat={hat} inpaintGlow={state.confirmed && state.enabled} compact />
          <div className="tutorial-inpaint-grid" role="group" aria-label="マスク塗りつぶし領域">
            {state.maskCells.map((painted, idx) => (
              <button
                key={CELL_LABELS[idx]}
                type="button"
                className={`tutorial-mask-cell${painted ? ' is-painted' : ''}`}
                aria-pressed={painted}
                aria-label={`${CELL_LABELS[idx]}を${state.tool === 'brush' ? 'マスク塗りつぶし' : '消しゴムで消去'}`}
                onClick={() => onToggleCell(idx)}
              />
            ))}
          </div>
        </div>

        <div className="tutorial-inpaint-controls">
          <div className="tutorial-tool-row" role="group" aria-label="マスクツール">
            <button
              type="button"
              className={`btn btn-small${state.tool === 'brush' ? ' btn-primary' : ''}`}
              aria-pressed={state.tool === 'brush'}
              onClick={() => onToolChange('brush')}
            >
              ブラシ
            </button>
            <button
              type="button"
              className={`btn btn-small${state.tool === 'eraser' ? ' btn-primary' : ''}`}
              aria-pressed={state.tool === 'eraser'}
              onClick={() => onToolChange('eraser')}
            >
              消しゴム
            </button>
            <button
              type="button"
              className="btn btn-small"
              disabled={state.history.length === 0}
              onClick={onUndo}
            >
              元に戻す
            </button>
          </div>

          <label className="field tutorial-range-field">
            <span>
              強さ（Strength）: <strong>{state.strength.toFixed(2)}</strong>
            </span>
            <input
              type="range"
              min="0.1"
              max="1.0"
              step="0.05"
              value={state.strength}
              onChange={(e) => onStrengthChange(Number(e.target.value))}
            />
          </label>

          <label className="tutorial-check-row">
            <input
              type="checkbox"
              checked={state.addOriginalImage}
              onChange={(e) => onToggleAddOriginal(e.target.checked)}
            />
            <span>元画像を加える（add_original_image）</span>
          </label>
          <p className="hint">
            ON でマスク外の画質劣化を防ぎます（境界にわずかな継ぎ目が出る場合は OFF）。マスク内の描き直し度合いは「強さ（Strength）」で調整します。
          </p>

          <button
            type="button"
            className={`btn btn-primary${paintedCount > 0 && !state.confirmed ? ' is-spotlight' : ''}`}
            disabled={paintedCount === 0}
            onClick={onConfirm}
          >
            {state.confirmed ? 'マスクを再確定' : 'マスクを確定'}
          </button>
        </div>
      </div>
    </section>
  );
}

interface ReferenceProps {
  state: PracticeReferenceState;
  sunset: boolean;
  hat: boolean;
  onAttach: () => void;
  onTypeChange: (type: PreciseReferenceType) => void;
  onStrengthChange: (strength: number) => void;
  onToggleEnabled: (enabled: boolean) => void;
}

export function TutorialReferencePanel({
  state,
  sunset,
  hat,
  onAttach,
  onTypeChange,
  onStrengthChange,
  onToggleEnabled,
}: ReferenceProps) {
  return (
    <section
      className="card tutorial-practice-card"
      data-coach-target="reference-practice-panel"
      aria-label="精密参照の練習"
    >
      <div className="tutorial-panel-head">
        <strong>精密参照（V5・練習）</strong>
        <span className="tutorial-badge">Opus 無料枠外・有効 1 枚あたり +5 Anlas</span>
      </div>

      <div className="tutorial-anlas-notice" role="note">
        <strong>Anlas の注意点：</strong>精密参照を有効にして生成すると、Opus の無料枠サイズであっても<strong>有効な参照画像 1 枚あたり +5 Anlas</strong> 消費します。不要なときは下部バーから「一時 OFF」にできます。
      </div>

      {!state.attached ? (
        <div className="tutorial-ref-empty">
          <p className="hint">参照画像をセットして、タイプ・強度の設定と下部バーの表示を確認しましょう。</p>
          <button type="button" className="btn btn-primary is-spotlight" onClick={onAttach}>
            練習用参照画像をセット
          </button>
        </div>
      ) : (
        <div className="tutorial-ref-body">
          <div className="tutorial-ref-preview">
            <SampleIllustration
              sunset={sunset}
              hat={hat}
              referenceBadge={state.enabled ? `${referenceTypeLabel(state.type)} · +5 Anlas` : '一時 OFF'}
              compact
            />
          </div>
          <div className="tutorial-ref-controls">
            <div className="tutorial-tool-row" role="radiogroup" aria-label="参照タイプ">
              {PRECISE_REFERENCE_TYPES.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={state.type === opt.value}
                  className={`btn btn-small${state.type === opt.value ? ' btn-primary' : ''}`}
                  onClick={() => onTypeChange(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <label className="field tutorial-range-field">
              <span>
                参照強度（Strength）: <strong>{state.strength.toFixed(1)}</strong>
              </span>
              <input
                type="range"
                min="0.1"
                max="1.0"
                step="0.1"
                value={state.strength}
                onChange={(e) => onStrengthChange(Number(e.target.value))}
              />
            </label>

            <label className="tutorial-check-row">
              <input
                type="checkbox"
                checked={state.enabled}
                onChange={(e) => onToggleEnabled(e.target.checked)}
              />
              <span>精密参照を有効にする（{state.enabled ? '+5 Anlas' : '0 Anlas / 一時 OFF'}）</span>
            </label>
          </div>
        </div>
      )}
    </section>
  );
}

import { useState } from 'react';
import { DownloadIcon, LockIcon, PinIcon } from '../components/icons';
import { SampleIllustration } from './SampleIllustration';
import type { CoachFeedback } from './tutorialData';

export interface PracticeGalleryItem {
  id: string;
  seed: number;
  label: string;
  sunset: boolean;
  hat: boolean;
  pinned: boolean;
  downloaded: boolean;
  sizeMb: number;
}

interface GalleryProps {
  items: readonly PracticeGalleryItem[];
  totalCount: number;
  usedMb: number;
  evictedLabel: string | null;
  onTogglePin: (id: string) => void;
  onDownload: (id: string) => void;
  onSimulateLimit: () => void;
}

export function TutorialGalleryRetentionPanel({
  items,
  totalCount,
  usedMb,
  evictedLabel,
  onTogglePin,
  onDownload,
  onSimulateLimit,
}: GalleryProps) {
  const ratioPct = Math.min(100, Math.round((totalCount / 30) * 100));

  return (
    <section
      className="card tutorial-practice-card"
      data-coach-target="gallery-retention-panel"
      aria-label="履歴上限と保存の練習"
    >
      <div className="tutorial-panel-head">
        <strong>生成履歴（メモリ一時保持）</strong>
        <span className="tutorial-badge">上限 30 枚 / 80 MB</span>
      </div>

      <div className="tutorial-memory-notice" role="note">
        <strong>注意：</strong>生成画像は<strong>このタブのメモリ内だけ</strong>に保持されます。ページのリロードやタブを閉じると消えるため、残したい画像はダウンロードしてください。
      </div>

      <div className="tutorial-meter-box">
        <div className="tutorial-meter-labels">
          <span>
            保持中: <strong>{totalCount} / 30 枚</strong>
          </span>
          <span>
            約 <strong>{usedMb.toFixed(1)} / 80.0 MB</strong>
          </span>
        </div>
        <div className="tutorial-meter-track" aria-hidden="true">
          <div className="tutorial-meter-fill" style={{ width: `${ratioPct}%` }} />
        </div>
      </div>

      {evictedLabel && (
        <div className="tutorial-eviction-banner" role="status">
          上限到達のため、未ピン留めで最も古い「{evictedLabel}」を自動破棄しました（ピン留め画像は保護されます）。
        </div>
      )}

      <div className="tutorial-gallery-actions">
        <button type="button" className="btn btn-primary btn-small is-spotlight" onClick={onSimulateLimit}>
          上限到達をシミュレート（追加生成）
        </button>
      </div>

      <ul className="tutorial-gallery-grid">
        {items.map((item) => (
          <li key={item.id} className={`tutorial-gallery-card${item.pinned ? ' is-pinned' : ''}`}>
            <SampleIllustration sunset={item.sunset} hat={item.hat} compact />
            <div className="tutorial-gallery-meta">
              <span className="tutorial-gallery-label">{item.label}</span>
              <span className="tutorial-gallery-seed">Seed {item.seed}</span>
            </div>
            <div className="tutorial-gallery-card-actions">
              <button
                type="button"
                className={`btn btn-small${item.pinned ? ' btn-primary' : ''}`}
                aria-pressed={item.pinned}
                onClick={() => onTogglePin(item.id)}
              >
                <PinIcon filled={item.pinned} />
                <span>{item.pinned ? 'ピン留め中' : 'ピン留め'}</span>
              </button>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => onDownload(item.id)}
              >
                <DownloadIcon />
                <span>{item.downloaded ? 'DL済み' : 'PNG保存（練習）'}</span>
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface ViewerProps {
  sunset: boolean;
  sunsetWeight: number;
  hat: boolean;
  basePrompt: string;
  characterPrompt: string;
  lockedSeed: number | null;
  onLockSeed: (seed: number) => void;
  onActionDone: () => void;
  onFeedback: (fb: CoachFeedback) => void;
}

const SAMPLE_SEED = 184920314;

export function TutorialViewerNsfwPanel({
  sunset,
  sunsetWeight,
  hat,
  basePrompt,
  characterPrompt,
  lockedSeed,
  onLockSeed,
  onActionDone,
  onFeedback,
}: ViewerProps) {
  const [zoom, setZoom] = useState(100);
  const [showPrompt, setShowPrompt] = useState(false);
  const [showCompare, setShowCompare] = useState(false);
  const [nsfwExpanded, setNsfwExpanded] = useState(false);

  const handleZoom = (delta: number) => {
    const next = Math.max(50, Math.min(200, zoom + delta));
    setZoom(next);
    onActionDone();
    onFeedback({
      action: `画像詳細の倍率を ${zoom}% → ${next}% に変更しました`,
      before: `表示倍率 ${zoom}%`,
      after: `表示倍率 ${next}%`,
      point: '100% 時は左右スワイプで画像切替、拡大・縮小時はドラッグで細部をパン確認できます。',
    });
  };

  const handleToggleNsfw = () => {
    const next = !nsfwExpanded;
    setNsfwExpanded(next);
    onActionDone();
    onFeedback({
      action: next ? 'NSFW 検知の詳細カードを展開しました' : 'NSFW 検知の詳細カードを閉じました',
      before: nsfwExpanded ? '2 モデルのスコア詳細表示' : 'ミニバー表示',
      after: next ? 'nsfwjs + nsfw-detector-android の 2 モデル詳細表示' : 'ミニバー表示',
      point: 'nsfwjs（MobileNetV2）と nsfw-detector-android の 2 モデルがすべてブラウザ内でローカル判定します（外部へ画像は送信しません）。',
    });
  };

  const handleLockSeed = () => {
    onLockSeed(SAMPLE_SEED);
    onActionDone();
    onFeedback({
      action: `シード ${SAMPLE_SEED} を次の生成に固定しました`,
      before: lockedSeed ? `固定シード ${lockedSeed}` : 'ランダムシード',
      after: `固定シード ${SAMPLE_SEED}`,
      point: '構図を保ったまま服装や背景タグだけ少し変えたいときに便利です。',
    });
  };

  const handleToggleCompare = () => {
    const next = !showCompare;
    setShowCompare(next);
    onActionDone();
    onFeedback({
      action: next ? '2 枚の比較表示をオンにしました' : '比較表示を閉じました',
      before: showCompare ? 'A / B 並べて比較' : '単体詳細表示',
      after: next ? 'A / B 並べて比較（タグ差分確認）' : '単体詳細表示',
      point: '比較画面では 2 枚の画像を並べたり切り替えたりしながら、設定やタグの差分を確認できます。',
    });
  };

  return (
    <section
      className="card tutorial-practice-card"
      data-coach-target="viewer-practice-panel"
      aria-label="画像詳細画面の練習"
    >
      <div className="tutorial-viewer-mock">
        <div className="tutorial-viewer-topbar">
          <span className="tutorial-viewer-meta">1 / 3 · Seed {SAMPLE_SEED} · 832×1216</span>
          <div className="tutorial-viewer-toolbar">
            <button type="button" className="btn btn-small" onClick={() => handleZoom(-25)} disabled={zoom <= 50}>
              −
            </button>
            <button type="button" className="btn btn-small" onClick={() => setZoom(100)}>
              {zoom}%
            </button>
            <button type="button" className="btn btn-small" onClick={() => handleZoom(25)} disabled={zoom >= 200}>
              +
            </button>
            <button
              type="button"
              className={`btn btn-small${lockedSeed === SAMPLE_SEED ? ' btn-primary' : ''}`}
              onClick={handleLockSeed}
            >
              <LockIcon />
              <span>{lockedSeed === SAMPLE_SEED ? 'シード固定中' : 'このシードを使う'}</span>
            </button>
            <button
              type="button"
              className={`btn btn-small${showCompare ? ' btn-primary' : ''}`}
              aria-pressed={showCompare}
              onClick={handleToggleCompare}
            >
              比較
            </button>
            <button
              type="button"
              className={`btn btn-small${showPrompt ? ' btn-primary' : ''}`}
              aria-expanded={showPrompt}
              onClick={() => {
                setShowPrompt((v) => !v);
                onActionDone();
              }}
            >
              プロンプト詳細
            </button>
          </div>
        </div>

        <div className="tutorial-viewer-stage">
          {showCompare ? (
            <div className="tutorial-compare-grid">
              <div>
                <div className="tutorial-compare-badge">A：帽子あり</div>
                <SampleIllustration sunset={sunset} sunsetWeight={sunsetWeight} hat compact />
              </div>
              <div>
                <div className="tutorial-compare-badge is-b">B：帽子なし</div>
                <SampleIllustration sunset={sunset} sunsetWeight={sunsetWeight} hat={false} compact />
              </div>
            </div>
          ) : (
            <div className="tutorial-viewer-zoom-wrap" style={{ transform: `scale(${zoom / 100})` }}>
              <SampleIllustration sunset={sunset} sunsetWeight={sunsetWeight} hat={hat} />
            </div>
          )}
        </div>

        {showPrompt && (
          <div className="tutorial-viewer-prompt-box">
            <div>
              <strong>ベース：</strong>
              <code>{basePrompt || '（空）'}</code>
            </div>
            <div>
              <strong>キャラ1：</strong>
              <code>{characterPrompt || '（空）'}</code>
            </div>
          </div>
        )}

        <div className="tutorial-nsfw-box">
          <button
            type="button"
            className={`btn btn-small tutorial-nsfw-toggle${!nsfwExpanded ? ' is-spotlight' : ''}`}
            aria-expanded={nsfwExpanded}
            onClick={handleToggleNsfw}
          >
            <span>NSFW 判定（ブラウザ内ローカル・2 モデル）</span>
            <strong>{nsfwExpanded ? '詳細を閉じる' : 'NSFW 判定詳細を見る'}</strong>
          </button>

          {nsfwExpanded && (
            <div className="tutorial-nsfw-details">
              <div className="tutorial-nsfw-model">
                <div className="tutorial-nsfw-model-head">
                  <strong>nsfwjs（MobileNetV2）</strong>
                  <span className="tutorial-badge">ローカル判定（練習値）</span>
                </div>
                <ul className="tutorial-nsfw-bars">
                  <li>
                    <span>Drawing</span>
                    <span className="tutorial-nsfw-track">
                      <span className="tutorial-nsfw-fill is-safe" style={{ width: '91%' }} />
                    </span>
                    <span>91.2%</span>
                  </li>
                  <li>
                    <span>Neutral</span>
                    <span className="tutorial-nsfw-track">
                      <span className="tutorial-nsfw-fill is-safe" style={{ width: '7%' }} />
                    </span>
                    <span>7.1%</span>
                  </li>
                  <li>
                    <span>Sexy</span>
                    <span className="tutorial-nsfw-track">
                      <span className="tutorial-nsfw-fill is-warn" style={{ width: '1.3%' }} />
                    </span>
                    <span>1.3%</span>
                  </li>
                  <li>
                    <span>Hentai / Porn</span>
                    <span className="tutorial-nsfw-track">
                      <span className="tutorial-nsfw-fill is-danger" style={{ width: '0.4%' }} />
                    </span>
                    <span>0.4%</span>
                  </li>
                </ul>
              </div>

              <div className="tutorial-nsfw-model">
                <div className="tutorial-nsfw-model-head">
                  <strong>nsfw-detector-android</strong>
                  <span className="tutorial-badge">ローカル判定（練習値）</span>
                </div>
                <ul className="tutorial-nsfw-bars">
                  <li>
                    <span>nonnude</span>
                    <span className="tutorial-nsfw-track">
                      <span className="tutorial-nsfw-fill is-safe" style={{ width: '98%' }} />
                    </span>
                    <span>98.4%</span>
                  </li>
                  <li>
                    <span>nude</span>
                    <span className="tutorial-nsfw-track">
                      <span className="tutorial-nsfw-fill is-danger" style={{ width: '1.6%' }} />
                    </span>
                    <span>1.6%</span>
                  </li>
                </ul>
              </div>
              <p className="hint">
                ※ チュートリアルではモデル実ロードを行わず練習値を表示しています。本番でも画像は外部送信せずブラウザ内で推論します（数値は参考値です）。
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

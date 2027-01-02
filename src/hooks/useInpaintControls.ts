import { useCallback, useEffect, useRef } from 'react';
import type { DialogApi } from '../components/Dialogs';
import type { GeneratedImage } from './useImages';
import type { InpaintSessionStore } from './useInpaintSession';
import type { ReferenceImageStore } from './useReferenceImage';

export interface UseInpaintControlsOptions {
  inpaint: InpaintSessionStore;
  referenceImage: ReferenceImageStore;
  confirm: DialogApi['confirm'];
  show: (message: string, durationMs?: number) => void;
  collapseDock: () => void;
}

export interface InpaintControls {
  handleConfirmInpaint: () => void;
  onStartInpaintFromImage: (image: GeneratedImage) => void;
  onStartInpaintFromFile: (file: File) => void;
  onResumeInpaint: () => void;
  onToggleInpaintEnabled: (enabled: boolean) => void;
  onDiscardInpaint: () => void;
  onDisableInpaint: () => void;
}

/**
 * 精密参照とインペイントの相互排他および開始・再開・確定・切替・破棄の操作を集約する。
 */
export function useInpaintControls({
  inpaint,
  referenceImage,
  confirm,
  show,
  collapseDock,
}: UseInpaintControlsOptions): InpaintControls {
  const ensurePreciseReferenceOffForInpaint = useCallback(
    async (okLabel = '一時 OFF にして開く'): Promise<boolean> => {
      if (referenceImage.activeItems.length === 0) return true;
      const ok = await confirm(
        'インペイントでは精密参照を使えません。精密参照を一時 OFF にして切り替えますか？',
        { okLabel },
      );
      if (!ok) return false;
      referenceImage.disableAll();
      show('精密参照を一時 OFF にしました');
      return true;
    },
    [referenceImage.activeItems.length, referenceImage.disableAll, confirm, show],
  );

  // 精密参照を後から追加・ON にした場合はインペイントを自動で一時 OFF にする（相互排他）
  const activeReferenceCount = referenceImage.activeItems.length;
  const prevActiveReferenceCountRef = useRef(activeReferenceCount);
  useEffect(() => {
    const prev = prevActiveReferenceCountRef.current;
    prevActiveReferenceCountRef.current = activeReferenceCount;
    if (activeReferenceCount > prev && inpaint.activeSession) {
      inpaint.setEnabled(false);
      show('精密参照を有効にしたため、インペイントを一時 OFF にしました');
    }
  }, [activeReferenceCount, inpaint.activeSession, inpaint.setEnabled, show]);

  const handleStartInpaintFromImage = useCallback(
    async (image: GeneratedImage) => {
      if (!(await ensurePreciseReferenceOffForInpaint())) return;
      const ok = await inpaint.startFromBlob(image.blob, `生成画像（シード ${image.seed}）`, {
        width: image.width,
        height: image.height,
      });
      if (ok) collapseDock();
      else show('インペイント用の画像を読み込めませんでした');
    },
    [ensurePreciseReferenceOffForInpaint, inpaint.startFromBlob, collapseDock, show],
  );

  const handleStartInpaintFromFile = useCallback(
    async (file: File) => {
      if (!(await ensurePreciseReferenceOffForInpaint())) return;
      const ok = await inpaint.startFromFile(file);
      if (ok) collapseDock();
      else show('インペイント用の画像を読み込めませんでした');
    },
    [ensurePreciseReferenceOffForInpaint, inpaint.startFromFile, collapseDock, show],
  );

  const handleResumeInpaint = useCallback(async () => {
    if (!(await ensurePreciseReferenceOffForInpaint())) return;
    collapseDock();
    inpaint.resume();
  }, [ensurePreciseReferenceOffForInpaint, collapseDock, inpaint.resume]);

  const handleConfirmInpaint = useCallback(() => {
    if (referenceImage.activeItems.length > 0) {
      referenceImage.disableAll();
    }
    if (inpaint.confirm()) {
      collapseDock();
      show('インペイントを確定しました。「生成する」ボタンから実行できます');
    }
  }, [referenceImage.activeItems.length, referenceImage.disableAll, inpaint.confirm, collapseDock, show]);

  const handleToggleInpaintEnabled = useCallback(
    async (enabled: boolean) => {
      if (enabled) {
        if (!(await ensurePreciseReferenceOffForInpaint('一時 OFF にして有効化'))) return;
      }
      inpaint.setEnabled(enabled);
    },
    [ensurePreciseReferenceOffForInpaint, inpaint.setEnabled],
  );

  const handleDiscardInpaint = useCallback(async () => {
    const ok = await confirm(
      'インペイントの一時保持データ（ベース画像とマスク）を完全に破棄しますか？',
      { okLabel: '破棄', danger: true },
    );
    if (!ok) return;
    inpaint.discard();
    show('インペイントの一時保持データを破棄しました');
  }, [confirm, inpaint.discard, show]);

  const onStartInpaintFromImage = useCallback(
    (img: GeneratedImage) => {
      void handleStartInpaintFromImage(img);
    },
    [handleStartInpaintFromImage],
  );
  const onStartInpaintFromFile = useCallback(
    (file: File) => {
      void handleStartInpaintFromFile(file);
    },
    [handleStartInpaintFromFile],
  );
  const onResumeInpaint = useCallback(() => {
    void handleResumeInpaint();
  }, [handleResumeInpaint]);
  const onToggleInpaintEnabled = useCallback(
    (enabled: boolean) => {
      void handleToggleInpaintEnabled(enabled);
    },
    [handleToggleInpaintEnabled],
  );
  const onDiscardInpaint = useCallback(() => {
    void handleDiscardInpaint();
  }, [handleDiscardInpaint]);
  const onDisableInpaint = useCallback(() => {
    inpaint.setEnabled(false);
  }, [inpaint.setEnabled]);

  return {
    handleConfirmInpaint,
    onStartInpaintFromImage,
    onStartInpaintFromFile,
    onResumeInpaint,
    onToggleInpaintEnabled,
    onDiscardInpaint,
    onDisableInpaint,
  };
}

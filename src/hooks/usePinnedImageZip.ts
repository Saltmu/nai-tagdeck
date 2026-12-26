import { useCallback, useEffect, useRef, useState } from 'react';
import { downloadBlob, timeStamp } from '../lib/browser';
import { imageFileName } from '../lib/imageFileName';
import type { GeneratedImage } from './useImages';

export function usePinnedImageZip(images: readonly GeneratedImage[], onDownloaded: (id: string) => void) {
  const [zipError, setZipError] = useState('');
  const [zipping, setZipping] = useState(false);
  const zippingRef = useRef(false);
  const imagesRef = useRef(images);
  imagesRef.current = images;
  const onDownloadedRef = useRef(onDownloaded);
  onDownloadedRef.current = onDownloaded;
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const downloadPinnedZip = useCallback(async () => {
    const targets = imagesRef.current.filter((img) => img.pinned);
    if (targets.length === 0 || zippingRef.current) return;
    zippingRef.current = true;
    setZipping(true);
    setZipError('');
    const stillPresent = () =>
      aliveRef.current && targets.every((target) => imagesRef.current.some((img) => img.id === target.id));
    try {
      const files = [];
      for (const image of [...targets].reverse()) {
        if (!stillPresent()) return;
        files.push({
          name: imageFileName(image),
          data: new Uint8Array(await image.blob.arrayBuffer()),
        });
      }
      if (!stillPresent()) return;
      // ZIP 作成時のみ読む（初期チャンクには含めない）
      const { imageZipBlob } = await import('../lib/imageZip');
      if (!stillPresent()) return;
      downloadBlob(`nai-tagdeck-pinned-${timeStamp()}.zip`, imageZipBlob(files));
      for (const image of targets) onDownloadedRef.current(image.id);
    } catch {
      if (stillPresent()) {
        setZipError('ZIP の作成に失敗しました');
      }
    } finally {
      zippingRef.current = false;
      if (aliveRef.current) {
        setZipping(false);
      }
    }
  }, []);

  return {
    zipping,
    zipError,
    downloadPinnedZip,
  };
}

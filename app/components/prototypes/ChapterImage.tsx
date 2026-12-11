'use client';

import { useEffect, useState } from 'react';
import { assetPath } from '../../utils/assetPath';
import styles from './InfiniteNodeMapPrototype.module.css';

type ImageLoadStatus = 'loading' | 'loaded' | 'failed';
const chapterImageStatusCache = new Map<string, ImageLoadStatus>();
const chapterImagePromiseCache = new Map<string, Promise<ImageLoadStatus>>();

export function preloadChapterImage(src: string): Promise<ImageLoadStatus> {
  const existingStatus = chapterImageStatusCache.get(src);
  if (existingStatus === 'loaded' || existingStatus === 'failed') {
    return Promise.resolve(existingStatus);
  }

  const cached = chapterImagePromiseCache.get(src);
  if (cached) return cached;

  chapterImageStatusCache.set(src, 'loading');
  const promise = new Promise<ImageLoadStatus>((resolve) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      const status: ImageLoadStatus = image.naturalWidth > 0 && image.naturalHeight > 0 ? 'loaded' : 'failed';
      chapterImageStatusCache.set(src, status);
      resolve(status);
    };
    image.onerror = () => {
      chapterImageStatusCache.set(src, 'failed');
      resolve('failed');
    };
    image.src = src;
    image.decode?.()
      .then(() => {
        if (image.naturalWidth > 0 && image.naturalHeight > 0) {
          chapterImageStatusCache.set(src, 'loaded');
          resolve('loaded');
        }
      })
      .catch(() => {});
  });
  chapterImagePromiseCache.set(src, promise);
  return promise;
}

export function ChapterImage({
  src,
  label,
}: {
  src: string;
  label: string;
}) {
  const resolvedSrc = assetPath(src);
  const [imageState, setImageState] = useState(() => ({
    src: resolvedSrc,
    status: chapterImageStatusCache.get(resolvedSrc) ?? 'loading',
  }));
  const status = imageState.src === resolvedSrc
    ? imageState.status
    : chapterImageStatusCache.get(resolvedSrc) ?? 'loading';

  useEffect(() => {
    let cancelled = false;
    preloadChapterImage(resolvedSrc).then((nextStatus) => {
      if (!cancelled) setImageState({ src: resolvedSrc, status: nextStatus });
    });
    return () => {
      cancelled = true;
    };
  }, [resolvedSrc]);

  if (status === 'failed') {
    return (
      <span className={styles.fallback}>
        {label}
        <br />
        {resolvedSrc}
      </span>
    );
  }

  return (
    <img
      className={`${styles.chapterImage}${status === 'loading' ? ` ${styles.imageLoading}` : ''}`}
      src={resolvedSrc}
      alt={label}
      draggable={false}
      onLoad={(event) => {
        const image = event.currentTarget;
        const nextStatus: ImageLoadStatus = image.naturalWidth > 0 && image.naturalHeight > 0 ? 'loaded' : 'failed';
        chapterImageStatusCache.set(resolvedSrc, nextStatus);
        setImageState({ src: resolvedSrc, status: nextStatus });
      }}
      onError={() => {
        chapterImageStatusCache.set(resolvedSrc, 'failed');
        setImageState({ src: resolvedSrc, status: 'failed' });
      }}
    />
  );
}

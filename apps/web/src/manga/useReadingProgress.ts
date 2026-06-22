/**
 * @file useReadingProgress.ts
 * @description React hook for persisting and restoring the last-read page
 * cursor within a manga folder.
 *
 * Strategy: the server is the source of truth (upserted via the manga API),
 * but we also write to localStorage as a fast local fallback so the reader
 * works even if the progress API is slow or offline.
 *
 * On mount the hook:
 *   1. Returns the localStorage cursor immediately (zero-latency render).
 *   2. Fetches the server progress in the background.
 *   3. If the server cursor is newer, updates state and localStorage.
 */

import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';

/** Local storage key format: `manga_progress_<folderId>`. */
const storageKey = (folderId: string) => `manga_progress_${folderId}`;

interface UseReadingProgressResult {
  /** The cursor (last s3Key) to pass as ?cursor= on the first page load. */
  cursor: string | null;
  /** Whether the progress is still being fetched from the server. */
  loading: boolean;
  /**
   * Call this after each page load to update the stored progress.
   *
   * @param lastS3Key  The s3Key of the last image on the page just loaded.
   */
  updateProgress: (lastS3Key: string) => void;
}

/**
 * useReadingProgress — persist and restore manga reading position.
 *
 * @param folderId  VFS folder ObjectId string.
 * @returns `{ cursor, loading, updateProgress }`.
 */
export function useReadingProgress(folderId: string): UseReadingProgressResult {
  // IMPL: initialise from localStorage so there is no flash of "start from page 1"
  const [cursor, setCursor] = useState<string | null>(() => {
    return localStorage.getItem(storageKey(folderId));
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    api.manga
      .getProgress(folderId)
      .then((progress) => {
        if (cancelled) return;
        if (progress?.lastS3Key) {
          // Server progress wins if it exists; write back to localStorage
          setCursor(progress.lastS3Key);
          localStorage.setItem(storageKey(folderId), progress.lastS3Key);
        }
      })
      .catch(() => {
        // Non-fatal: continue with localStorage cursor if server is unreachable
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [folderId]);

  /**
   * Persists the latest cursor to localStorage immediately.
   * The server upserts progress automatically on every getPage call,
   * so no explicit API call is needed here.
   */
  const updateProgress = useCallback(
    (lastS3Key: string) => {
      setCursor(lastS3Key);
      localStorage.setItem(storageKey(folderId), lastS3Key);
    },
    [folderId],
  );

  return { cursor, loading, updateProgress };
}

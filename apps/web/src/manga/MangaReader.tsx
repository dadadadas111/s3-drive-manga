/**
 * @file MangaReader.tsx
 * @description Paginated manga reader component.
 *
 * Displays a page of images (presigned S3 GET URLs) fetched from the API.
 * Key behaviours:
 *   - Resumes at the user's last-read position via `useReadingProgress`.
 *   - When the user clicks "Next page", the response for that page is already
 *     in-flight because the previous page's response included `prefetchCursor`
 *     and we fired a background fetch against it.
 *   - Images are displayed as a vertical scroll strip (the standard manga
 *     reading experience on mobile).
 *
 * IMPL: prefetch is triggered when the current page loads, not on scroll.
 * A more sophisticated version would use IntersectionObserver to prefetch
 * when the last image enters the viewport.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, MangaPageResponse } from '../lib/api';
import { useReadingProgress } from './useReadingProgress';

/**
 * MangaReader — vertical-scroll image reader with prefetch.
 * Route: /manga/:id  (id is the VFS folder ObjectId)
 */
export default function MangaReader() {
  const { id: folderId = '' } = useParams<{ id: string }>();
  const { cursor: savedCursor, loading: progressLoading, updateProgress } = useReadingProgress(folderId);

  const [page, setPage] = useState<MangaPageResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // IMPL: store the prefetched next-next page in a ref so it is available
  // immediately when the user clicks "Next page"
  const prefetchCache = useRef<Map<string, Promise<MangaPageResponse>>>(new Map());

  /**
   * Loads a page by cursor.
   * If the page was already prefetched, the cached promise resolves instantly.
   *
   * @param cursor  s3Key cursor, or undefined for the first page.
   */
  const loadPage = useCallback(
    async (cursor: string | undefined) => {
      setLoading(true);
      setError(null);

      try {
        const cacheKey = cursor ?? '__first__';
        let promise = prefetchCache.current.get(cacheKey);
        if (!promise) {
          // IMPL: not in cache — fetch normally
          promise = api.manga.getPage(folderId, cursor);
          prefetchCache.current.set(cacheKey, promise);
        }

        const result = await promise;
        setPage(result);

        // Update reading progress with the last image on this page
        const lastUrl = result.urls[result.urls.length - 1];
        if (lastUrl && result.nextCursor) {
          updateProgress(result.nextCursor);
        }

        // IMPL: fire prefetch for the next-next page while the user reads this one
        if (result.prefetchCursor) {
          const prefetchKey = result.prefetchCursor;
          if (!prefetchCache.current.has(prefetchKey)) {
            const prefetchPromise = api.manga.getPage(folderId, result.prefetchCursor);
            prefetchCache.current.set(prefetchKey, prefetchPromise);
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load page');
      } finally {
        setLoading(false);
      }
    },
    [folderId, updateProgress],
  );

  // Load the first page once reading progress is resolved
  useEffect(() => {
    if (progressLoading) return;
    void loadPage(savedCursor ?? undefined);
  }, [progressLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  if (progressLoading || loading) return <p style={{ padding: '2rem' }}>Loading…</p>;
  if (error) return <p style={{ color: 'red', padding: '2rem' }}>Error: {error}</p>;
  if (!page) return null;

  return (
    <div
      style={{
        maxWidth: '800px',
        margin: '0 auto',
        padding: '1rem',
        fontFamily: 'sans-serif',
      }}
    >
      {/* Header */}
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '1rem',
        }}
      >
        <h2 style={{ margin: 0 }}>Manga Reader</h2>
        <span style={{ color: '#666', fontSize: '0.9rem' }}>
          {page.urls.length} / {page.totalImages} images
        </span>
      </header>

      {/* Image strip — vertical scroll */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        {page.urls.map((url, idx) => (
          <img
            key={idx}
            src={url}
            alt={`Page image ${idx + 1}`}
            style={{ width: '100%', display: 'block', borderRadius: '2px' }}
            loading="lazy"
          />
        ))}
      </div>

      {/* Navigation */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          gap: '1rem',
          marginTop: '2rem',
          paddingBottom: '2rem',
        }}
      >
        {page.nextCursor ? (
          <button
            onClick={() => void loadPage(page.nextCursor!)}
            style={{ padding: '0.6rem 1.5rem', fontSize: '1rem', cursor: 'pointer' }}
          >
            Next page →
          </button>
        ) : (
          <p style={{ color: '#666' }}>End of chapter</p>
        )}
      </div>
    </div>
  );
}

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
 *   - Two display modes:
 *       • "strip" (default): vertical scroll — standard webtoon / mobile experience.
 *       • "spread": two-up side-by-side layout — traditional comic double-page spread.
 *   - Keyboard navigation: ← / → arrows navigate between pages; S toggles spread mode.
 *
 * IMPL: prefetch is triggered when the current page loads, not on scroll.
 * A more sophisticated version would use IntersectionObserver to prefetch
 * when the last image enters the viewport.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, MangaPageResponse } from '../lib/api';
import { useReadingProgress } from './useReadingProgress';

/** Display mode for the reader. */
type DisplayMode = 'strip' | 'spread';

/**
 * MangaReader — vertical-scroll or double-spread image reader with prefetch.
 * Route: /manga/:id  (id is the VFS folder ObjectId)
 */
export default function MangaReader() {
  const { id: folderId = '' } = useParams<{ id: string }>();
  const { cursor: savedCursor, loading: progressLoading, updateProgress } = useReadingProgress(folderId);

  const [page, setPage] = useState<MangaPageResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [displayMode, setDisplayMode] = useState<DisplayMode>('strip');

  // IMPL: store the prefetched next-next page in a ref so it is available
  // immediately when the user clicks "Next page"
  const prefetchCache = useRef<Map<string, Promise<MangaPageResponse>>>(new Map());

  // Track the cursor history so ← can navigate backwards within the session
  const cursorHistory = useRef<Array<string | undefined>>([]);
  const [currentHistoryIndex, setCurrentHistoryIndex] = useState(-1);

  /**
   * Loads a page by cursor.
   * If the page was already prefetched, the cached promise resolves instantly.
   *
   * @param cursor  s3Key cursor, or undefined for the first page.
   * @param pushHistory  Whether to push this cursor onto the navigation history stack.
   */
  const loadPage = useCallback(
    async (cursor: string | undefined, pushHistory = true) => {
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

        // Maintain a session history so ← arrow key can go back
        if (pushHistory) {
          cursorHistory.current = [...cursorHistory.current.slice(0, currentHistoryIndex + 1), cursor];
          setCurrentHistoryIndex((i) => i + 1);
        }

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
    [folderId, updateProgress, currentHistoryIndex],
  );

  // Load the first page once reading progress is resolved
  useEffect(() => {
    if (progressLoading) return;
    void loadPage(savedCursor ?? undefined);
  }, [progressLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  // IMPL: keyboard navigation
  //   ArrowRight / ArrowDown → next page
  //   ArrowLeft  / ArrowUp   → previous page (session history only)
  //   s / S                  → toggle spread mode
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (loading) return;
      switch (e.key) {
        case 'ArrowRight':
        case 'ArrowDown':
          if (page?.nextCursor) {
            void loadPage(page.nextCursor);
          }
          break;

        case 'ArrowLeft':
        case 'ArrowUp': {
          const prevIndex = currentHistoryIndex - 1;
          if (prevIndex >= 0) {
            const prevCursor = cursorHistory.current[prevIndex];
            setCurrentHistoryIndex(prevIndex);
            void loadPage(prevCursor, false);
          }
          break;
        }

        case 's':
        case 'S':
          setDisplayMode((m) => (m === 'strip' ? 'spread' : 'strip'));
          break;
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loading, page, currentHistoryIndex, loadPage]);

  if (progressLoading || loading) return <p style={{ padding: '2rem' }}>Loading…</p>;
  if (error) return <p style={{ color: 'red', padding: '2rem' }}>Error: {error}</p>;
  if (!page) return null;

  /** Pair up images for spread mode: [img0, img1], [img2, img3], … */
  const spreadPairs: Array<[string, string | null]> = [];
  if (displayMode === 'spread') {
    for (let i = 0; i < page.urls.length; i += 2) {
      spreadPairs.push([page.urls[i], page.urls[i + 1] ?? null]);
    }
  }

  return (
    <div
      style={{
        maxWidth: displayMode === 'spread' ? '1200px' : '800px',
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
          gap: '0.5rem',
          flexWrap: 'wrap',
        }}
      >
        <h2 style={{ margin: 0 }}>Manga Reader</h2>

        {/* Spread mode toggle */}
        <button
          onClick={() => setDisplayMode((m) => (m === 'strip' ? 'spread' : 'strip'))}
          title="Toggle double-page spread mode (S)"
          style={{ padding: '0.3rem 0.8rem', fontSize: '0.85rem', cursor: 'pointer' }}
        >
          {displayMode === 'spread' ? 'Strip mode' : 'Spread mode'}
        </button>

        <span style={{ color: '#666', fontSize: '0.9rem' }}>
          {page.urls.length} / {page.totalImages} images
        </span>
      </header>

      {/* Keyboard hints */}
      <p style={{ color: '#999', fontSize: '0.78rem', margin: '0 0 1rem' }}>
        ← / → to navigate pages &nbsp;|&nbsp; S to toggle spread
      </p>

      {/* Image display */}
      {displayMode === 'strip' ? (
        /* Vertical strip — standard webtoon layout */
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
      ) : (
        /* Double-page spread — two images side by side per row */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {spreadPairs.map(([left, right], pairIdx) => (
            <div
              key={pairIdx}
              style={{ display: 'flex', gap: '4px', alignItems: 'flex-start' }}
            >
              <img
                src={left}
                alt={`Spread ${pairIdx * 2 + 1}`}
                style={{ flex: 1, minWidth: 0, display: 'block', borderRadius: '2px' }}
                loading="lazy"
              />
              {right ? (
                <img
                  src={right}
                  alt={`Spread ${pairIdx * 2 + 2}`}
                  style={{ flex: 1, minWidth: 0, display: 'block', borderRadius: '2px' }}
                  loading="lazy"
                />
              ) : (
                /* Odd-count page: empty right cell to keep layout consistent */
                <div style={{ flex: 1 }} />
              )}
            </div>
          ))}
        </div>
      )}

      {/* Navigation */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          gap: '1rem',
          marginTop: '2rem',
          paddingBottom: '2rem',
          alignItems: 'center',
        }}
      >
        {/* Previous-page button — available if we have session history */}
        {currentHistoryIndex > 0 && (
          <button
            onClick={() => {
              const prevIndex = currentHistoryIndex - 1;
              const prevCursor = cursorHistory.current[prevIndex];
              setCurrentHistoryIndex(prevIndex);
              void loadPage(prevCursor, false);
            }}
            style={{ padding: '0.6rem 1.5rem', fontSize: '1rem', cursor: 'pointer' }}
          >
            ← Prev page
          </button>
        )}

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

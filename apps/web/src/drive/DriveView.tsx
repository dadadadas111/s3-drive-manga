/**
 * @file DriveView.tsx
 * @description Virtual file system browser component.
 *
 * Renders the contents of the current folder as a grid of file/folder cards.
 * Supports navigation into subfolders, toggling a folder's viewMode to "manga",
 * and launching the UploadManager to add files.
 *
 * State model:
 *   - `folderId` — the folder currently being viewed (null = root)
 *   - `nodes` — the children fetched from the API
 *   - `uploading` — whether the UploadManager panel is open
 */

import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, VirtualNode } from '../lib/api';
import UploadManager from './UploadManager';

/**
 * DriveView — file tree browser.
 * Reads the optional :folderId route param so deep-links work.
 */
export default function DriveView() {
  const { folderId } = useParams<{ folderId?: string }>();
  const navigate = useNavigate();

  const [nodes, setNodes] = useState<VirtualNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  /** Reload the current folder's children from the API. */
  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const children = await api.vfs.listChildren(folderId ?? null);
      setNodes(children);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load folder');
    } finally {
      setLoading(false);
    }
  }, [folderId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Navigate into a subfolder. */
  const openFolder = (node: VirtualNode) => {
    navigate(`/drive/${node._id}`);
  };

  /** Open the manga reader for a folder with viewMode: manga. */
  const openManga = (node: VirtualNode) => {
    navigate(`/manga/${node._id}`);
  };

  /** Toggle a folder's viewMode and refresh the listing. */
  const toggleViewMode = async (node: VirtualNode) => {
    const next = node.viewMode === 'manga' ? 'drive' : 'manga';
    await api.vfs.setViewMode(node._id, next);
    await refresh();
  };

  /** Soft-delete a node and refresh. */
  const trash = async (node: VirtualNode) => {
    if (!window.confirm(`Move "${node.name}" to trash?`)) return;
    await api.vfs.trash(node._id);
    await refresh();
  };

  if (loading) return <p>Loading…</p>;
  if (error) return <p style={{ color: 'red' }}>Error: {error}</p>;

  return (
    <div style={{ fontFamily: 'sans-serif', padding: '1rem' }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1rem' }}>
        <h1 style={{ margin: 0 }}>Drive</h1>
        <button onClick={() => setUploading((u) => !u)}>
          {uploading ? 'Close upload' : 'Upload files'}
        </button>
      </header>

      {uploading && (
        <UploadManager
          parentId={folderId}
          onComplete={() => {
            setUploading(false);
            void refresh();
          }}
        />
      )}

      {nodes.length === 0 ? (
        <p style={{ color: '#666' }}>This folder is empty.</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: '0.5rem' }}>
          {nodes.map((node) => (
            <li
              key={node._id}
              style={{
                border: '1px solid #ddd',
                borderRadius: '6px',
                padding: '0.75rem 1rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem',
              }}
            >
              {/* Thumbnail (files only) — falls back to generic icon until worker runs */}
              {node.type === 'file' && node.thumbKey ? (
                <img
                  src={`/api/vfs/${node._id}/thumb`}
                  alt=""
                  style={{ width: '40px', height: '40px', objectFit: 'cover', borderRadius: '4px' }}
                />
              ) : (
                <span style={{ fontSize: '1.4rem' }}>
                  {node.type === 'folder' ? (node.viewMode === 'manga' ? '📚' : '📁') : '🖼'}
                </span>
              )}

              {/* Name / primary action */}
              <button
                style={{ flex: 1, textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer', fontSize: '1rem' }}
                onClick={() =>
                  node.type === 'folder'
                    ? node.viewMode === 'manga'
                      ? openManga(node)
                      : openFolder(node)
                    : undefined
                }
              >
                {node.name}
              </button>

              {/* Size (files only) */}
              {node.type === 'file' && (
                <span style={{ color: '#999', fontSize: '0.85rem' }}>
                  {(node.size / 1024).toFixed(1)} KB
                </span>
              )}

              {/* Folder actions */}
              {node.type === 'folder' && (
                <button
                  onClick={() => void toggleViewMode(node)}
                  title={node.viewMode === 'manga' ? 'Switch to drive mode' : 'Enable manga mode'}
                  style={{ fontSize: '0.8rem' }}
                >
                  {node.viewMode === 'manga' ? 'Drive mode' : 'Manga mode'}
                </button>
              )}

              {/* Trash */}
              <button
                onClick={() => void trash(node)}
                title="Move to trash"
                style={{ color: '#c00', background: 'none', border: 'none', cursor: 'pointer' }}
              >
                🗑
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * @file api.ts
 * @description Typed API client for the s3-drive-manga NestJS backend.
 * All requests include the stored JWT as a Bearer token.
 *
 * Usage:
 *   import { api } from './lib/api';
 *   const children = await api.vfs.listChildren(folderId);
 */

/** Shape of a VirtualNode document returned by the API. */
export interface VirtualNode {
  _id: string;
  name: string;
  path: string;
  parentId: string | null;
  type: 'file' | 'folder';
  s3Key?: string;
  contentType?: string;
  size: number;
  viewMode: 'drive' | 'manga';
  ownerId: string;
  trashed: boolean;
  /** S3 key of the generated thumbnail. Undefined until the thumbnail worker runs. */
  thumbKey?: string;
  createdAt: string;
  updatedAt: string;
}

/** Response from POST /upload/init */
export interface InitUploadResponse {
  uploadId: string;
  s3Key: string;
}

/** Response from GET /manga/:folderId/page */
export interface MangaPageResponse {
  urls: string[];
  /** Parallel to urls; null when the thumbnail worker has not yet run for that image. */
  thumbUrls: Array<string | null>;
  nextCursor: string | null;
  prefetchCursor: string | null;
  totalImages: number;
}

/** Stored reading progress for a folder. */
export interface ReadingProgress {
  userId: string;
  folderId: string;
  lastS3Key: string;
  lastIndex: number;
  updatedAt: string;
}

const BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';

/**
 * Returns the stored JWT from localStorage.
 * Returns an empty string if the user is not authenticated.
 */
function getToken(): string {
  return localStorage.getItem('jwt') ?? '';
}

/**
 * Sends an authenticated JSON request to the API.
 *
 * @param path    API path (e.g. "/vfs/children?folderId=...").
 * @param init    Standard fetch RequestInit options (method, body, etc.).
 * @returns Parsed JSON response body.
 * @throws Error with the API error message if the response is not 2xx.
 */
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${getToken()}`,
      ...init.headers,
    },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error((body as { message?: string }).message ?? res.statusText);
  }

  return res.json() as Promise<T>;
}

/** Namespaced API methods. */
export const api = {
  vfs: {
    /**
     * Lists the immediate children of a folder (or the root).
     *
     * @param folderId  ObjectId string, or null for root-level nodes.
     * @returns Array of VirtualNode documents.
     */
    listChildren: (folderId: string | null): Promise<VirtualNode[]> => {
      const qs = folderId ? `?folderId=${folderId}` : '';
      return request<VirtualNode[]>(`/vfs/children${qs}`);
    },

    /**
     * Resolves the breadcrumb path to a node.
     *
     * @param nodeId  Node ObjectId string.
     * @returns Array of ancestor nodes from root to target.
     */
    getPath: (nodeId: string): Promise<VirtualNode[]> =>
      request<VirtualNode[]>(`/vfs/${nodeId}/path`),

    /**
     * Sets a folder's viewMode.
     *
     * @param folderId  Folder ObjectId string.
     * @param viewMode  "drive" or "manga".
     * @returns The updated VirtualNode.
     */
    setViewMode: (folderId: string, viewMode: 'drive' | 'manga'): Promise<VirtualNode> =>
      request<VirtualNode>(`/vfs/${folderId}/view-mode`, {
        method: 'PATCH',
        body: JSON.stringify({ viewMode }),
      }),

    /**
     * Soft-deletes a node.
     *
     * @param nodeId  Node ObjectId string.
     */
    trash: (nodeId: string): Promise<{ trashed: boolean }> =>
      request<{ trashed: boolean }>(`/vfs/${nodeId}`, { method: 'DELETE' }),

    /**
     * Restores a trashed node back to active state.
     *
     * @param nodeId  Node ObjectId string.
     */
    restore: (nodeId: string): Promise<{ restored: boolean }> =>
      request<{ restored: boolean }>(`/vfs/${nodeId}/restore`, { method: 'PATCH' }),

    /**
     * Lists the top-level trashed nodes for the current user.
     *
     * @returns Array of trashed VirtualNode documents.
     */
    listTrash: (): Promise<VirtualNode[]> =>
      request<VirtualNode[]>('/vfs/trash'),
  },

  upload: {
    /**
     * Initiates a multipart upload session.
     *
     * @param filename     Original filename.
     * @param contentType  MIME type.
     * @param parentId     Optional parent folder ObjectId.
     * @returns `{ uploadId, s3Key }`.
     */
    init: (
      filename: string,
      contentType: string,
      parentId?: string,
    ): Promise<InitUploadResponse> =>
      request<InitUploadResponse>('/upload/init', {
        method: 'POST',
        body: JSON.stringify({ filename, contentType, parentId }),
      }),

    /**
     * Gets a presigned PUT URL for one upload chunk.
     *
     * @param s3Key       Object key from init.
     * @param uploadId    Upload session ID from init.
     * @param partNumber  1-based chunk index.
     * @returns `{ url: string }`.
     */
    partUrl: (s3Key: string, uploadId: string, partNumber: number): Promise<{ url: string }> =>
      request<{ url: string }>('/upload/part-url', {
        method: 'POST',
        body: JSON.stringify({ s3Key, uploadId, partNumber }),
      }),

    /**
     * Completes the multipart upload and creates the VFS node.
     *
     * @param payload  Full completion payload.
     * @returns The newly created VirtualNode.
     */
    complete: (payload: {
      s3Key: string;
      uploadId: string;
      parts: Array<{ PartNumber: number; ETag: string }>;
      filename: string;
      contentType: string;
      size: number;
      parentId?: string;
    }): Promise<VirtualNode> =>
      request<VirtualNode>('/upload/complete', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },

  manga: {
    /**
     * Gets a paginated batch of presigned image URLs for a manga folder.
     *
     * @param folderId  Folder ObjectId string.
     * @param cursor    Last s3Key from the previous page; omit for the first page.
     * @returns `MangaPageResponse` with urls, cursors, and total count.
     */
    getPage: (folderId: string, cursor?: string): Promise<MangaPageResponse> => {
      const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
      return request<MangaPageResponse>(`/manga/${folderId}/page${qs}`);
    },

    /**
     * Gets the user's stored reading progress for a folder.
     *
     * @param folderId  Folder ObjectId string.
     * @returns ReadingProgress or null if no progress has been recorded.
     */
    getProgress: (folderId: string): Promise<ReadingProgress | null> =>
      request<ReadingProgress | null>(`/manga/${folderId}/progress`),
  },
};

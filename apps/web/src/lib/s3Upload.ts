/**
 * @file s3Upload.ts
 * @description Client-side multipart upload helper.
 * Splits a File into fixed-size chunks, requests a presigned PUT URL for each
 * chunk from the API, PUTs the chunk bytes directly to S3, then calls the
 * API to complete the session.
 *
 * This keeps bytes off the application server — the server only handles the
 * small JSON handshake payloads.
 *
 * AWS S3 multipart rules:
 *   - Minimum part size: 5 MB (except the final part).
 *   - Maximum parts: 10,000.
 *   - Each PUT response contains an ETag header that must be echoed back.
 */

import { api } from './api';

/** Minimum chunk size: 5 MiB (AWS requirement for all parts except the last). */
const CHUNK_SIZE = 5 * 1024 * 1024;

/** Progress callback arguments. */
export interface UploadProgressEvent {
  /** Number of parts successfully uploaded so far. */
  uploadedParts: number;
  /** Total number of parts for this file. */
  totalParts: number;
  /** 0–100 percentage. */
  percent: number;
}

/** Options for `uploadFileToS3`. */
export interface UploadOptions {
  /** Called after each part completes. Use to update a progress bar. */
  onProgress?: (event: UploadProgressEvent) => void;
  /** ObjectId of the destination folder in the VFS. */
  parentId?: string;
}

/**
 * Performs a full multipart upload of a single File to S3 via the API.
 *
 * @param file     The browser File object to upload.
 * @param options  Progress callback and optional VFS parent folder.
 * @returns The created VirtualNode document from the server.
 */
export async function uploadFileToS3(
  file: File,
  options: UploadOptions = {},
): Promise<ReturnType<typeof api.upload.complete>> {
  const { onProgress, parentId } = options;

  // IMPL: Phase 1 — initiate the multipart session
  const { uploadId, s3Key } = await api.upload.init(file.name, file.type, parentId);

  // IMPL: split the file into chunks of CHUNK_SIZE (last chunk may be smaller)
  const totalParts = Math.ceil(file.size / CHUNK_SIZE);
  const completedParts: Array<{ PartNumber: number; ETag: string }> = [];

  for (let partNumber = 1; partNumber <= totalParts; partNumber++) {
    const start = (partNumber - 1) * CHUNK_SIZE;
    const end = Math.min(start + CHUNK_SIZE, file.size);
    const chunk = file.slice(start, end);

    // IMPL: get a fresh presigned URL for this part
    const { url } = await api.upload.partUrl(s3Key, uploadId, partNumber);

    // IMPL: PUT the chunk bytes directly to S3; collect the ETag from the response
    const putResponse = await fetch(url, {
      method: 'PUT',
      body: chunk,
      headers: { 'Content-Type': file.type },
    });

    if (!putResponse.ok) {
      throw new Error(`Failed to upload part ${partNumber}: ${putResponse.statusText}`);
    }

    // S3 returns the ETag in a response header — required for the complete call
    const etag = putResponse.headers.get('ETag');
    if (!etag) throw new Error(`S3 did not return ETag for part ${partNumber}`);

    completedParts.push({ PartNumber: partNumber, ETag: etag });

    if (onProgress) {
      onProgress({
        uploadedParts: partNumber,
        totalParts,
        percent: Math.round((partNumber / totalParts) * 100),
      });
    }
  }

  // IMPL: Phase 3 — complete the session; the server assembles parts on S3
  // and creates the VFS node in one atomic call
  return api.upload.complete({
    s3Key,
    uploadId,
    parts: completedParts,
    filename: file.name,
    contentType: file.type,
    size: file.size,
    parentId,
  });
}

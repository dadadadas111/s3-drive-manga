/**
 * @file upload.service.ts
 * @description Orchestrates S3 presigned multipart upload alongside VFS node
 * creation. Acts as the bridge between StorageService (AWS) and VfsService
 * (MongoDB tree).
 *
 * Upload flow:
 *   1. Client calls POST /upload/init    → get uploadId + s3Key
 *   2. Client calls POST /upload/part-url (×N per chunk) → get presigned PUT URL
 *   3. Client PUTs each chunk directly to S3 using the presigned URL
 *   4. Client calls POST /upload/complete → assemble parts + create VFS node
 */

import { Injectable } from '@nestjs/common';
import { StorageService, CompletedPart } from '../storage/storage.service';
import { VfsService } from '../vfs/vfs.service';
import { v4 as uuidv4 } from 'uuid';

/** Response shape returned to the client when an upload is initiated. */
export interface InitUploadResult {
  /** S3 multipart uploadId — must be sent with every subsequent call. */
  uploadId: string;
  /** Stable S3 object key assigned to this file. */
  s3Key: string;
}

@Injectable()
export class UploadService {
  constructor(
    private readonly storageService: StorageService,
    private readonly vfsService: VfsService,
  ) {}

  /**
   * Phase 1 — Registers a multipart upload with S3 and returns the session ids.
   * The s3Key is deterministic: `{ownerId}/{uuid}.{ext}` — unique per file,
   * namespaced per user so IAM prefix policies can restrict access.
   *
   * @param filename     Original filename (used to extract the extension).
   * @param contentType  MIME type of the file.
   * @param ownerId      Authenticated user's ID.
   * @returns `{ uploadId, s3Key }` for the client to use in part-url calls.
   */
  async initUpload(
    filename: string,
    contentType: string,
    ownerId: string,
  ): Promise<InitUploadResult> {
    // IMPL: derive extension from original filename; default to empty string
    const ext = filename.includes('.') ? `.${filename.split('.').pop()}` : '';
    const s3Key = `${ownerId}/${uuidv4()}${ext}`;
    const uploadId = await this.storageService.createMultipartUpload(s3Key, contentType);
    return { uploadId, s3Key };
  }

  /**
   * Phase 2 — Generates a presigned PUT URL for a single chunk.
   *
   * @param s3Key       The key from initUpload.
   * @param uploadId    The uploadId from initUpload.
   * @param partNumber  1-based chunk index.
   * @returns A short-lived HTTPS PUT URL.
   */
  async getPartUrl(s3Key: string, uploadId: string, partNumber: number): Promise<string> {
    return this.storageService.presignPart(s3Key, uploadId, partNumber);
  }

  /**
   * Phase 3 — Completes the multipart upload and creates the VFS node.
   * Called by the client after all parts have been successfully PUT.
   *
   * @param s3Key       The key from initUpload.
   * @param uploadId    The uploadId from initUpload.
   * @param parts       Array of `{ PartNumber, ETag }` collected from S3 PUT responses.
   * @param filename    Display name for the VFS node.
   * @param contentType MIME type.
   * @param size        Total file size in bytes.
   * @param parentId    Optional VFS parent folder ObjectId.
   * @param ownerId     Authenticated user's ID.
   * @returns The newly created VirtualNode document.
   */
  async completeUpload(
    s3Key: string,
    uploadId: string,
    parts: CompletedPart[],
    filename: string,
    contentType: string,
    size: number,
    parentId: string | undefined,
    ownerId: string,
  ) {
    // IMPL: complete on S3 first; only create the VFS node if S3 succeeds
    await this.storageService.completeMultipart(s3Key, uploadId, parts);

    return this.vfsService.createNode(
      {
        name: filename,
        type: 'file',
        s3Key,
        contentType,
        size,
        parentId,
      },
      ownerId,
    );
  }
}

/**
 * @file storage.service.ts
 * @description Wraps AWS SDK v3 multipart upload operations and URL presigning.
 *
 * Key design decision: bytes NEVER pass through this server.
 * The browser receives presigned PUT URLs for each part and uploads directly to
 * S3. This service only orchestrates the three-phase handshake:
 *   1. createMultipartUpload  → returns uploadId
 *   2. presignPart            → returns a short-lived PUT URL per chunk
 *   3. completeMultipart      → assembles the parts in S3
 *
 * AWS SDK v3 docs: https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/
 */

import { Injectable } from '@nestjs/common';
import {
  S3Client,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
  GetObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createS3Client } from './s3.client';

/** Shape of a completed part descriptor required by S3's CompleteMultipart call. */
export interface CompletedPart {
  /** 1-based part index, must match the order used during upload. */
  PartNumber: number;
  /** ETag returned by S3 when the browser PUTs the part — echoed back here. */
  ETag: string;
}

@Injectable()
export class StorageService {
  private readonly s3: S3Client;
  private readonly bucket: string;
  private readonly presignExpiry: number;

  constructor() {
    // IMPL: client and config pulled from environment at startup
    this.s3 = createS3Client();
    this.bucket = process.env.AWS_S3_BUCKET ?? '';
    this.presignExpiry = parseInt(process.env.S3_PRESIGN_EXPIRY_SECONDS ?? '3600', 10);
  }

  /**
   * Phase 1 — Initiates a multipart upload session with S3.
   *
   * @param s3Key  Destination object key within the bucket (e.g. "userId/folder/file.jpg").
   * @param contentType  MIME type forwarded so S3 stores the correct Content-Type header.
   * @returns The `uploadId` string that must accompany all subsequent part/complete calls.
   */
  async createMultipartUpload(s3Key: string, contentType: string): Promise<string> {
    // IMPL: CreateMultipartUploadCommand returns an UploadId that ties all parts together
    const response = await this.s3.send(
      new CreateMultipartUploadCommand({
        Bucket: this.bucket,
        Key: s3Key,
        ContentType: contentType,
      }),
    );

    if (!response.UploadId) {
      throw new Error(`S3 did not return an UploadId for key: ${s3Key}`);
    }

    return response.UploadId;
  }

  /**
   * Phase 2 — Generates a presigned PUT URL for a single multipart chunk.
   * The browser calls this once per chunk and then PUTs the bytes directly.
   *
   * @param s3Key       Object key (must match the key used in createMultipartUpload).
   * @param uploadId    The uploadId returned by createMultipartUpload.
   * @param partNumber  1-based chunk index (S3 allows 1–10,000).
   * @returns A short-lived HTTPS URL the browser can PUT the chunk bytes to.
   */
  async presignPart(s3Key: string, uploadId: string, partNumber: number): Promise<string> {
    // IMPL: UploadPartCommand is presigned — no bytes pass through the server
    const command = new UploadPartCommand({
      Bucket: this.bucket,
      Key: s3Key,
      UploadId: uploadId,
      PartNumber: partNumber,
    });

    return getSignedUrl(this.s3, command, { expiresIn: this.presignExpiry });
  }

  /**
   * Phase 3 — Tells S3 to assemble all uploaded parts into the final object.
   * Must be called after every part has been successfully PUT by the browser.
   *
   * @param s3Key      Object key.
   * @param uploadId   The uploadId from phase 1.
   * @param parts      Array of `{ PartNumber, ETag }` descriptors echoed from the browser.
   * @returns The final S3 object URL (unsigned, for reference storage in MongoDB).
   */
  async completeMultipart(
    s3Key: string,
    uploadId: string,
    parts: CompletedPart[],
  ): Promise<string> {
    // IMPL: parts must be sorted by PartNumber — S3 will reject an unsorted list
    const sorted = [...parts].sort((a, b) => a.PartNumber - b.PartNumber);

    await this.s3.send(
      new CompleteMultipartUploadCommand({
        Bucket: this.bucket,
        Key: s3Key,
        UploadId: uploadId,
        MultipartUpload: { Parts: sorted },
      }),
    );

    return `https://${this.bucket}.s3.${process.env.AWS_REGION}.amazonaws.com/${s3Key}`;
  }

  /**
   * Aborts an in-progress multipart upload to avoid S3 storage charges for
   * incomplete parts. Should be called if the user cancels or an error occurs.
   *
   * @param s3Key     Object key.
   * @param uploadId  The uploadId to abort.
   */
  async abortMultipart(s3Key: string, uploadId: string): Promise<void> {
    await this.s3.send(
      new AbortMultipartUploadCommand({
        Bucket: this.bucket,
        Key: s3Key,
        UploadId: uploadId,
      }),
    );
  }

  /**
   * Generates a short-lived presigned GET URL for a stored object.
   * Used by the manga reader to serve signed image URLs without making
   * the bucket public.
   *
   * @param s3Key  Object key to generate a GET URL for.
   * @returns A presigned HTTPS URL valid for `presignExpiry` seconds.
   */
  async presignGet(s3Key: string): Promise<string> {
    // IMPL: separate expiry could be configured for reads vs writes
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: s3Key,
    });

    return getSignedUrl(this.s3, command, { expiresIn: this.presignExpiry });
  }
}

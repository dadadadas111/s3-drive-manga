/**
 * @file manga.service.ts
 * @description Manga reader service. Given a folder ID, returns an ordered,
 * paginated batch of presigned GET URLs for the images inside.
 *
 * Key behaviours:
 * - Images are ordered by `s3Key` (lexicographic). Uploading as
 *   "001.jpg", "002.jpg", etc. produces correct chapter order without extra
 *   sort metadata.
 * - Pagination uses a cursor (last s3Key seen) so the client can prefetch
 *   the next page before the user finishes scrolling the current one.
 * - Reading progress is upserted on each page load.
 * - The response includes a `prefetchCursor` field pointing two pages ahead
 *   so the React client can fire a background request proactively.
 */

import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { VirtualNode, VirtualNodeDocument } from '../vfs/schemas/virtual-node.schema';
import { ReadingProgress, ReadingProgressDocument } from './schemas/reading-progress.schema';
import { StorageService } from '../storage/storage.service';

/** Response shape for a single page of manga images. */
export interface MangaPageResult {
  /** Presigned GET URLs for full-resolution images, one per image, in display order. */
  urls: string[];
  /**
   * Presigned GET URLs for thumbnails, parallel-indexed to `urls`.
   * Null entry when a thumbnail has not been generated yet (worker not run).
   * The client should fall back to `urls[i]` when `thumbUrls[i]` is null.
   */
  thumbUrls: Array<string | null>;
  /** Cursor to pass as `?cursor=` on the next page request. Null on the last page. */
  nextCursor: string | null;
  /**
   * Cursor two pages ahead — the client should prefetch this in the background
   * while the user reads the current page.
   */
  prefetchCursor: string | null;
  /** Total number of images in the folder (for progress display). */
  totalImages: number;
}

@Injectable()
export class MangaService {
  private readonly pageSize: number;
  private readonly prefetchPages: number;

  constructor(
    @InjectModel(VirtualNode.name)
    private readonly nodeModel: Model<VirtualNodeDocument>,
    @InjectModel(ReadingProgress.name)
    private readonly progressModel: Model<ReadingProgressDocument>,
    private readonly storageService: StorageService,
  ) {
    this.pageSize = parseInt(process.env.MANGA_PAGE_SIZE ?? '20', 10);
    this.prefetchPages = parseInt(process.env.MANGA_PREFETCH_PAGES ?? '2', 10);
  }

  /**
   * Returns a paginated batch of presigned image URLs for a manga folder.
   * Persists reading progress so the reader can resume on next visit.
   *
   * @param folderId  ObjectId string of the folder with viewMode: manga.
   * @param cursor    Last s3Key seen by the client; omit to start from the beginning.
   * @param userId    Authenticated user ID.
   * @returns A `MangaPageResult` with URLs, cursors, and total count.
   */
  async getPage(
    folderId: string,
    cursor: string | undefined,
    userId: string,
  ): Promise<MangaPageResult> {
    // IMPL: verify the folder exists and has manga mode enabled
    const folder = await this.nodeModel
      .findOne({
        _id: new Types.ObjectId(folderId),
        type: 'folder',
        viewMode: 'manga',
        trashed: false,
      })
      .lean()
      .exec();

    if (!folder) {
      throw new NotFoundException(
        `Folder ${folderId} not found or not in manga mode`,
      );
    }

    // IMPL: count total images for progress display — cheap because parentId is indexed
    const totalImages = await this.nodeModel.countDocuments({
      parentId: new Types.ObjectId(folderId),
      type: 'file',
      trashed: false,
    });

    // IMPL: fetch one page of images, sorted by s3Key for stable order
    const imageFilter: Record<string, unknown> = {
      parentId: new Types.ObjectId(folderId),
      type: 'file',
      trashed: false,
    };
    if (cursor) {
      // cursor is the s3Key of the last image on the previous page
      imageFilter['s3Key'] = { $gt: cursor };
    }

    const images = await this.nodeModel
      .find(imageFilter)
      .sort({ s3Key: 1 })
      .limit(this.pageSize)
      .lean()
      .exec();

    // IMPL: presign each s3Key and its thumbKey (if available) — parallel to minimize latency
    const urls = await Promise.all(
      images.map((img) => this.storageService.presignGet(img.s3Key!)),
    );

    // Presign thumbnail keys where available; null entries fall back to the full URL on the client
    const thumbUrls = await Promise.all(
      images.map((img) =>
        img.thumbKey ? this.storageService.presignGet(img.thumbKey) : Promise.resolve(null),
      ),
    );

    // Determine the cursors for the next page and the prefetch hint
    const lastImage = images[images.length - 1];
    const nextCursor = images.length === this.pageSize && lastImage ? lastImage.s3Key! : null;

    // Look ahead `prefetchPages` pages to find the prefetch cursor
    let prefetchCursor: string | null = null;
    if (nextCursor) {
      const prefetchImages = await this.nodeModel
        .find({
          parentId: new Types.ObjectId(folderId),
          type: 'file',
          trashed: false,
          s3Key: { $gt: nextCursor },
        })
        .sort({ s3Key: 1 })
        .limit(this.pageSize * this.prefetchPages)
        .lean()
        .exec();

      const prefetchLast = prefetchImages[prefetchImages.length - 1];
      prefetchCursor = prefetchLast?.s3Key ?? null;
    }

    // IMPL: upsert progress — fire-and-forget, non-fatal if it fails
    if (lastImage?.s3Key) {
      const lastIndex = cursor
        ? await this.nodeModel.countDocuments({
            parentId: new Types.ObjectId(folderId),
            type: 'file',
            trashed: false,
            s3Key: { $lte: lastImage.s3Key },
          })
        : images.length - 1;

      this.progressModel
        .findOneAndUpdate(
          { userId, folderId: new Types.ObjectId(folderId) },
          { $set: { lastS3Key: lastImage.s3Key, lastIndex } },
          { upsert: true, new: true },
        )
        .exec()
        .catch(() => {
          // Non-fatal: progress loss is acceptable; do not surface to the client
        });
    }

    return { urls, thumbUrls, nextCursor, prefetchCursor, totalImages };
  }

  /**
   * Retrieves the stored reading progress for a user/folder pair.
   * Returns null if the user has never opened this folder.
   *
   * @param folderId  Folder ObjectId string.
   * @param userId    Authenticated user ID.
   * @returns Progress document or null.
   */
  async getProgress(
    folderId: string,
    userId: string,
  ): Promise<ReadingProgressDocument | null> {
    return this.progressModel
      .findOne({ userId, folderId: new Types.ObjectId(folderId) })
      .exec();
  }
}

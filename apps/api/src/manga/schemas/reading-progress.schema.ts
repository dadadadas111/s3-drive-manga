/**
 * @file reading-progress.schema.ts
 * @description Mongoose schema for persisting a user's reading position in a
 * manga folder. Upserted on every page request so the reader always resumes
 * at the last viewed page.
 */

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type ReadingProgressDocument = ReadingProgress & Document;

@Schema({ timestamps: true, collection: 'reading_progress' })
export class ReadingProgress {
  /** The user who is reading. */
  @Prop({ required: true, index: true })
  userId!: string;

  /** The folder (viewMode: manga) being read. */
  @Prop({ type: Types.ObjectId, required: true, index: true })
  folderId!: Types.ObjectId;

  /**
   * S3 key of the last image the user loaded.
   * The manga service uses this as the cursor to resume pagination.
   */
  @Prop({ required: true })
  lastS3Key!: string;

  /** 0-based index of the last image within the folder (for display purposes). */
  @Prop({ default: 0 })
  lastIndex!: number;
}

export const ReadingProgressSchema = SchemaFactory.createForClass(ReadingProgress);

// Compound unique index: one progress record per (user, folder).
ReadingProgressSchema.index({ userId: 1, folderId: 1 }, { unique: true });

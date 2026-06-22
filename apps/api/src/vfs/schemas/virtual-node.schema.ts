/**
 * @file virtual-node.schema.ts
 * @description Mongoose schema for a node in the virtual file system tree.
 *
 * Every file and folder uploaded through the drive is represented as a
 * VirtualNode document. The tree is encoded as an adjacency list via `parentId`.
 * Folder nodes carry a `viewMode` field that, when set to "manga", activates
 * the manga-reader route for that folder's contents.
 *
 * ACL field is present on the schema for future sharing support but is not
 * enforced by any middleware yet — see README "What's Stubbed".
 */

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

/** Controls how the drive UI renders a folder's contents. */
export type ViewMode = 'drive' | 'manga';

/** A single access control entry: who can do what. */
export interface AclEntry {
  /** User ID (JWT sub) granted access. */
  userId: string;
  /** Permission level granted to this user. */
  permission: 'read' | 'write' | 'admin';
}

export type VirtualNodeDocument = VirtualNode & Document;

@Schema({ timestamps: true, collection: 'virtual_nodes' })
export class VirtualNode {
  /** Human-readable display name (filename or folder name). */
  @Prop({ required: true, trim: true })
  name!: string;

  /**
   * Full materialized path from the root, e.g. "/user123/comics/One Piece".
   * Stored denormalized for fast prefix queries (list all nodes under a path).
   */
  @Prop({ required: true, index: true })
  path!: string;

  /**
   * ObjectId of the parent folder node. Null for root-level nodes.
   * Indexed so "list children" queries are O(1) on the index.
   */
  @Prop({ type: Types.ObjectId, ref: 'VirtualNode', index: true, default: null })
  parentId!: Types.ObjectId | null;

  /** "folder" nodes hold no s3Key; "file" nodes always have one. */
  @Prop({ required: true, enum: ['file', 'folder'] })
  type!: 'file' | 'folder';

  /**
   * S3 object key for file nodes (e.g. "user123/abc123.jpg").
   * Undefined on folder nodes.
   */
  @Prop({ sparse: true })
  s3Key?: string;

  /** MIME type of the file (undefined for folders). */
  @Prop({ sparse: true })
  contentType?: string;

  /**
   * S3 object key of the generated thumbnail (e.g. "thumbs/user123/abc123.jpg").
   * Populated asynchronously after upload completion by the thumbnail worker.
   * Undefined until the worker runs; callers must treat this as optional.
   *
   * STUB: thumbnail generation itself is not implemented here. A Lambda/worker
   * function subscribed to S3 ObjectCreated events writes this key via
   * PATCH /vfs/:id/thumb-key. See upload.service.ts completeUpload for the
   * placeholder field set at upload time.
   */
  @Prop({ sparse: true })
  thumbKey?: string;

  /** File size in bytes (undefined for folders). */
  @Prop({ default: 0 })
  size!: number;

  /**
   * Rendering mode for folder nodes.
   * "manga" activates the paginated manga-reader route.
   * Defaults to "drive" (standard grid/list view).
   */
  @Prop({ enum: ['drive', 'manga'], default: 'drive' })
  viewMode!: ViewMode;

  /** Owner's user ID (JWT sub). Used for ownership checks. */
  @Prop({ required: true, index: true })
  ownerId!: string;

  /**
   * Access control list.
   * STUB: field is persisted but no request guard reads it yet.
   */
  @Prop({ type: Array, default: [] })
  acl!: AclEntry[];

  /** Soft-delete: trashed nodes are hidden from listings but not destroyed. */
  @Prop({ default: false })
  trashed!: boolean;

  /**
   * Timestamp when the node was moved to trash.
   * Used to support a "permanently delete items older than 30 days" policy.
   * Null on active nodes.
   */
  @Prop({ type: Date, default: null })
  trashedAt!: Date | null;
}

export const VirtualNodeSchema = SchemaFactory.createForClass(VirtualNode);

// Compound index: fetching all non-trashed children of a folder is the hottest query.
VirtualNodeSchema.index({ parentId: 1, trashed: 1 });
// Manga reader lists all files in a folder sorted by s3Key.
VirtualNodeSchema.index({ parentId: 1, type: 1, s3Key: 1 });

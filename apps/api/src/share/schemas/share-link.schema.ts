/**
 * @file share-link.schema.ts
 * @description Mongoose schema for a public share link.
 *
 * A ShareLink ties a VFS node (file or folder) to a short public token
 * so the holder can access it without authentication.
 *
 * Tokens are HMAC-SHA256 signed and encode an expiry timestamp so leaked
 * URLs become invalid after TTL. See share-token.ts for the token format.
 */

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type ShareLinkDocument = ShareLink & Document;

@Schema({ timestamps: true, collection: 'share_links' })
export class ShareLink {
  /**
   * The VFS node (file or folder) being shared.
   * Indexed so we can look up "what shares exist for node X".
   */
  @Prop({ type: Types.ObjectId, ref: 'VirtualNode', required: true, index: true })
  nodeId!: Types.ObjectId;

  /**
   * The user who created the share.
   * Used for ownership checks (only the owner can revoke).
   */
  @Prop({ required: true, index: true })
  ownerId!: string;

  /**
   * HMAC-SHA256 signed token embedded in the share URL.
   * Encodes the nodeId and an expiry timestamp; validated on every access.
   * See share-token.ts for the token format.
   */
  @Prop({ required: true, unique: true, index: true })
  token!: string;

  /** Human-readable label set by the owner (optional). */
  @Prop({ trim: true })
  label?: string;

  /**
   * Whether this share has been manually revoked.
   * Revoked links return 404; the document is kept for audit purposes.
   */
  @Prop({ default: false })
  revoked!: boolean;
}

export const ShareLinkSchema = SchemaFactory.createForClass(ShareLink);

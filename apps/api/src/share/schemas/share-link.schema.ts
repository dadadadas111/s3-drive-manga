/**
 * @file share-link.schema.ts
 * @description Mongoose schema for a public share link.
 *
 * A ShareLink ties a VFS node (file or folder) to a short public token
 * so the holder can access it without authentication.
 *
 * NOTE (intentional flaw — fixed in the next commit): the token is a plain
 * UUID with no expiry and no HMAC signature. Any URL that leaks is valid
 * forever. See share.service.ts for the fix.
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
   * Public token embedded in the share URL.
   *
   * INTENTIONAL FLAW: plain UUID — not signed, not expiring.
   * Any URL that leaks is permanently valid.
   * Fixed in the next commit by replacing this with an HMAC-signed, TTL-bearing token.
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

/**
 * @file share.service.ts
 * @description Service for creating, resolving, and revoking public share links.
 *
 * INTENTIONAL FLAW (fixed in the next commit):
 *   Tokens are plain UUIDs — no expiry, no HMAC signature.
 *   A leaked URL is valid indefinitely. The fix replaces `v4()` with an
 *   HMAC-signed payload that encodes an expiry timestamp.
 */

import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  GoneException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { ShareLink, ShareLinkDocument } from './schemas/share-link.schema';
import { VirtualNode, VirtualNodeDocument } from '../vfs/schemas/virtual-node.schema';

/** Public representation of a share link (token is included so the caller can build a URL). */
export interface ShareLinkResult {
  shareId: string;
  token: string;
  nodeId: string;
  label?: string;
  revoked: boolean;
  createdAt: Date;
}

@Injectable()
export class ShareService {
  constructor(
    @InjectModel(ShareLink.name)
    private readonly shareLinkModel: Model<ShareLinkDocument>,
    @InjectModel(VirtualNode.name)
    private readonly nodeModel: Model<VirtualNodeDocument>,
  ) {}

  /**
   * Creates a new share link for a VFS node.
   *
   * @param nodeId   ObjectId string of the node to share.
   * @param ownerId  Authenticated user's ID — must own the node.
   * @param label    Optional human-readable label.
   * @returns The created share link including the public token.
   *
   * FLAW: `uuidv4()` produces a non-expiring, unsigned token.
   */
  async createShareLink(
    nodeId: string,
    ownerId: string,
    label?: string,
  ): Promise<ShareLinkResult> {
    // Verify the caller owns the node
    const node = await this.nodeModel
      .findOne({ _id: new Types.ObjectId(nodeId), ownerId, trashed: false })
      .lean()
      .exec();

    if (!node) {
      throw new NotFoundException(`Node ${nodeId} not found or not owned by you`);
    }

    // INTENTIONAL FLAW: plain random token, no TTL, no signature
    const token = uuidv4();

    const link = await this.shareLinkModel.create({
      nodeId: new Types.ObjectId(nodeId),
      ownerId,
      token,
      label,
    });

    return this.toResult(link);
  }

  /**
   * Resolves a share token to its VFS node.
   * Returns the node so the caller can stream or redirect to it.
   *
   * @param token  The public token from the share URL.
   * @returns The corresponding VirtualNode document.
   * @throws NotFoundException if the token is unknown or the node was deleted.
   * @throws GoneException if the link has been revoked.
   */
  async resolveToken(token: string): Promise<VirtualNodeDocument> {
    const link = await this.shareLinkModel.findOne({ token }).lean().exec();

    if (!link) {
      throw new NotFoundException('Share link not found');
    }

    if (link.revoked) {
      throw new GoneException('This share link has been revoked');
    }

    // FLAW: no expiry check — a non-revoked token is valid forever

    const node = await this.nodeModel
      .findOne({ _id: link.nodeId, trashed: false })
      .exec();

    if (!node) {
      throw new NotFoundException('The shared node no longer exists');
    }

    return node;
  }

  /**
   * Lists all active share links created by an owner.
   *
   * @param ownerId  Authenticated user's ID.
   * @returns Array of share link summaries.
   */
  async listByOwner(ownerId: string): Promise<ShareLinkResult[]> {
    const links = await this.shareLinkModel
      .find({ ownerId, revoked: false })
      .sort({ createdAt: -1 })
      .lean()
      .exec();

    return links.map((l) => this.toResult(l));
  }

  /**
   * Revokes a share link so it can no longer be accessed.
   *
   * @param shareId  ObjectId string of the ShareLink document.
   * @param ownerId  Authenticated user's ID.
   */
  async revokeShareLink(shareId: string, ownerId: string): Promise<void> {
    const link = await this.shareLinkModel
      .findOneAndUpdate(
        { _id: new Types.ObjectId(shareId), ownerId },
        { $set: { revoked: true } },
        { new: true },
      )
      .exec();

    if (!link) {
      throw new ForbiddenException('Share link not found or not owned by you');
    }
  }

  private toResult(link: ShareLink & { _id?: Types.ObjectId; createdAt?: Date }): ShareLinkResult {
    return {
      shareId: (link._id as Types.ObjectId).toHexString(),
      token: link.token,
      nodeId: (link.nodeId as Types.ObjectId).toHexString(),
      label: link.label,
      revoked: link.revoked,
      createdAt: link.createdAt ?? new Date(),
    };
  }
}

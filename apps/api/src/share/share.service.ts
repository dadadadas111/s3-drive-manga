/**
 * @file share.service.ts
 * @description Service for creating, resolving, and revoking public share links.
 *
 * Tokens are now HMAC-SHA256 signed and carry an expiry timestamp.
 * Expired or tampered tokens are rejected at `resolveToken` time.
 * See share-token.ts for the full token format and validation logic.
 */

import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  GoneException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ShareLink, ShareLinkDocument } from './schemas/share-link.schema';
import { VirtualNode, VirtualNodeDocument } from '../vfs/schemas/virtual-node.schema';
import { createShareToken, verifyShareToken } from './share-token';

/** Public representation of a share link. */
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
   * The token is HMAC-SHA256 signed and encodes an expiry timestamp.
   *
   * @param nodeId   ObjectId string of the node to share.
   * @param ownerId  Authenticated user's ID — must own the node.
   * @param label    Optional human-readable label.
   * @returns The created share link including the signed public token.
   */
  async createShareLink(
    nodeId: string,
    ownerId: string,
    label?: string,
  ): Promise<ShareLinkResult> {
    const node = await this.nodeModel
      .findOne({ _id: new Types.ObjectId(nodeId), ownerId, trashed: false })
      .lean()
      .exec();

    if (!node) {
      throw new NotFoundException(`Node ${nodeId} not found or not owned by you`);
    }

    // IMPL: signed token — includes nodeId + expiry; validated on every access
    const token = createShareToken(nodeId);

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
   * Validates the HMAC signature and expiry before touching the database.
   *
   * @param token  The signed public token from the share URL.
   * @returns The corresponding VirtualNode document.
   * @throws UnauthorizedException if the token is invalid or expired.
   * @throws GoneException if the link has been revoked.
   * @throws NotFoundException if the node no longer exists.
   */
  async resolveToken(token: string): Promise<VirtualNodeDocument> {
    // IMPL: validate signature + expiry before any DB query
    let payload: { nodeId: string; expiresAt: number };
    try {
      payload = verifyShareToken(token);
    } catch (err) {
      throw new UnauthorizedException(
        err instanceof Error ? err.message : 'Invalid share token',
      );
    }

    // Check the persisted record exists and has not been revoked
    const link = await this.shareLinkModel.findOne({ token }).lean().exec();

    if (!link) {
      throw new NotFoundException('Share link not found');
    }

    if (link.revoked) {
      throw new GoneException('This share link has been revoked');
    }

    const node = await this.nodeModel
      .findOne({ _id: new Types.ObjectId(payload.nodeId), trashed: false })
      .exec();

    if (!node) {
      throw new NotFoundException('The shared node no longer exists');
    }

    return node;
  }

  /**
   * Lists all active (non-revoked) share links created by an owner.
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

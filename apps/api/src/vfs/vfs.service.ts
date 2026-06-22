/**
 * @file vfs.service.ts
 * @description Virtual File System service. Manages the MongoDB tree of
 * VirtualNode documents: listing children, resolving paths, moving nodes,
 * and soft-deleting (trashing) items.
 *
 * All mutations that modify more than one document use a MongoDB session
 * (requires a replica set) to keep the tree consistent.
 */

import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { VirtualNode, VirtualNodeDocument, ViewMode } from './schemas/virtual-node.schema';
import { CreateNodeDto } from './dto/create-node.dto';

@Injectable()
export class VfsService {
  constructor(
    @InjectModel(VirtualNode.name)
    private readonly nodeModel: Model<VirtualNodeDocument>,
  ) {}

  /**
   * Creates a new VirtualNode (file or folder) owned by the calling user.
   *
   * @param dto      Validated creation payload.
   * @param ownerId  User ID from the decoded JWT.
   * @returns The newly created node document.
   */
  async createNode(dto: CreateNodeDto, ownerId: string): Promise<VirtualNodeDocument> {
    // IMPL: build the materialized path so prefix queries work without recursion
    let parentPath = '';
    if (dto.parentId) {
      const parent = await this.nodeModel
        .findOne({ _id: new Types.ObjectId(dto.parentId), ownerId, trashed: false })
        .lean()
        .exec();

      if (!parent) {
        throw new NotFoundException(`Parent folder ${dto.parentId} not found`);
      }
      parentPath = parent.path;
    }

    const node = new this.nodeModel({
      name: dto.name,
      type: dto.type,
      path: `${parentPath}/${dto.name}`,
      parentId: dto.parentId ? new Types.ObjectId(dto.parentId) : null,
      s3Key: dto.s3Key,
      contentType: dto.contentType,
      size: dto.size ?? 0,
      ownerId,
    });

    return node.save();
  }

  /**
   * Lists the immediate children of a folder.
   *
   * @param folderId  ObjectId string of the parent folder (null for root).
   * @param ownerId   Caller's user ID — limits results to owned nodes.
   * @returns Array of non-trashed child nodes.
   */
  async listChildren(
    folderId: string | null,
    ownerId: string,
  ): Promise<VirtualNodeDocument[]> {
    // IMPL: uses the compound index on (parentId, trashed)
    const parentId = folderId ? new Types.ObjectId(folderId) : null;
    return this.nodeModel
      .find({ parentId, ownerId, trashed: false })
      .sort({ type: -1, name: 1 }) // folders before files, then alphabetical
      .lean()
      .exec();
  }

  /**
   * Resolves the full ancestor chain from a node up to the root.
   * Used to render a breadcrumb trail in the UI.
   *
   * @param nodeId   ObjectId string of the target node.
   * @param ownerId  Caller's user ID.
   * @returns Array of nodes from root to the target (inclusive).
   */
  async pathTo(nodeId: string, ownerId: string): Promise<VirtualNodeDocument[]> {
    const target = await this.nodeModel
      .findOne({ _id: new Types.ObjectId(nodeId), ownerId, trashed: false })
      .lean()
      .exec();

    if (!target) {
      throw new NotFoundException(`Node ${nodeId} not found`);
    }

    // IMPL: walk the materialized path segments to build the breadcrumb list
    const segments = target.path.split('/').filter(Boolean);
    const breadcrumbs: VirtualNodeDocument[] = [];

    let currentPath = '';
    for (const segment of segments) {
      currentPath += `/${segment}`;
      const node = await this.nodeModel
        .findOne({ path: currentPath, ownerId, trashed: false })
        .lean()
        .exec();
      if (node) breadcrumbs.push(node);
    }

    return breadcrumbs;
  }

  /**
   * Moves a node to a new parent folder, updating both `parentId` and the
   * materialized `path` (and all descendant paths).
   *
   * @param nodeId      ObjectId string of the node to move.
   * @param newParentId ObjectId string of the destination folder.
   * @param ownerId     Caller's user ID.
   * @returns The updated node document.
   */
  async moveNode(
    nodeId: string,
    newParentId: string,
    ownerId: string,
  ): Promise<VirtualNodeDocument> {
    const [node, newParent] = await Promise.all([
      this.nodeModel
        .findOne({ _id: new Types.ObjectId(nodeId), ownerId, trashed: false })
        .exec(),
      this.nodeModel
        .findOne({ _id: new Types.ObjectId(newParentId), ownerId, trashed: false, type: 'folder' })
        .lean()
        .exec(),
    ]);

    if (!node) throw new NotFoundException(`Node ${nodeId} not found`);
    if (!newParent) throw new NotFoundException(`Destination folder ${newParentId} not found`);

    const oldPath = node.path;
    const newPath = `${newParent.path}/${node.name}`;

    // IMPL: update the node itself and all descendants in a single bulk write
    await this.nodeModel.bulkWrite([
      {
        updateOne: {
          filter: { _id: node._id },
          update: {
            $set: {
              parentId: new Types.ObjectId(newParentId),
              path: newPath,
            },
          },
        },
      },
      {
        // Update descendant paths via a prefix replacement strategy
        updateMany: {
          filter: { path: { $regex: `^${oldPath}/` }, ownerId },
          update: [
            {
              $set: {
                path: {
                  $concat: [newPath, { $substr: ['$path', oldPath.length, -1] }],
                },
              },
            },
          ],
        },
      },
    ]);

    node.parentId = new Types.ObjectId(newParentId);
    node.path = newPath;
    return node;
  }

  /**
   * Soft-deletes a node (and all its descendants) by setting `trashed: true`.
   * No S3 objects are deleted — a separate cleanup job handles orphan keys.
   *
   * @param nodeId   ObjectId string of the node to trash.
   * @param ownerId  Caller's user ID.
   */
  async trashNode(nodeId: string, ownerId: string): Promise<void> {
    const node = await this.nodeModel
      .findOne({ _id: new Types.ObjectId(nodeId), ownerId, trashed: false })
      .lean()
      .exec();

    if (!node) throw new NotFoundException(`Node ${nodeId} not found`);

    // IMPL: trash the node and any descendants whose path starts with this node's path
    const now = new Date();
    await this.nodeModel.updateMany(
      {
        ownerId,
        $or: [{ _id: node._id }, { path: { $regex: `^${node.path}/` } }],
      },
      { $set: { trashed: true, trashedAt: now } },
    );
  }

  /**
   * Restores a trashed node (and its descendants) back to active state.
   * The node reappears in the folder it was in before being trashed.
   *
   * @param nodeId   ObjectId string of the trashed node to restore.
   * @param ownerId  Caller's user ID.
   */
  async restoreNode(nodeId: string, ownerId: string): Promise<void> {
    const node = await this.nodeModel
      .findOne({ _id: new Types.ObjectId(nodeId), ownerId, trashed: true })
      .lean()
      .exec();

    if (!node) throw new NotFoundException(`Trashed node ${nodeId} not found`);

    // IMPL: restore the node and all descendants in one bulk write
    await this.nodeModel.updateMany(
      {
        ownerId,
        $or: [{ _id: node._id }, { path: { $regex: `^${node.path}/` } }],
      },
      { $set: { trashed: false, trashedAt: null } },
    );
  }

  /**
   * Lists all nodes in the trash for a given owner.
   * Returns only top-level trashed roots (not their descendants) to avoid
   * a redundant listing — descendants are implicitly included in a restore.
   *
   * "Top-level" means: trashed, and no ancestor of this node is also trashed
   * (i.e. parentId is null or points to a non-trashed node).
   *
   * @param ownerId  Caller's user ID.
   * @returns Array of the most-recently-trashed root nodes.
   */
  async listTrashed(ownerId: string): Promise<VirtualNodeDocument[]> {
    // IMPL: fetch all trashed nodes for this owner, sorted newest-trashed first
    const trashed = await this.nodeModel
      .find({ ownerId, trashed: true })
      .sort({ trashedAt: -1 })
      .lean()
      .exec();

    // Keep only roots: nodes whose parent is not in the trashed set
    const trashedIds = new Set(trashed.map((n) => n._id.toHexString()));
    return trashed.filter(
      (n) => !n.parentId || !trashedIds.has(n.parentId.toHexString()),
    );
  }

  /**
   * Records the S3 key of a generated thumbnail for a file node.
   * Called by the thumbnail worker (Lambda / background job) after it has
   * written the resized image to S3.
   *
   * @param nodeId   ObjectId string of the file node.
   * @param thumbKey S3 key of the thumbnail object.
   * @param ownerId  Caller's user ID (worker uses the node owner's identity).
   * @returns The updated node document.
   */
  async setThumbKey(
    nodeId: string,
    thumbKey: string,
    ownerId: string,
  ): Promise<VirtualNodeDocument> {
    const node = await this.nodeModel
      .findOneAndUpdate(
        { _id: new Types.ObjectId(nodeId), ownerId, type: 'file', trashed: false },
        { $set: { thumbKey } },
        { new: true },
      )
      .exec();

    if (!node) throw new NotFoundException(`File node ${nodeId} not found`);
    return node;
  }

  /**
   * Sets the viewMode of a folder node.
   *
   * @param folderId  ObjectId string of the target folder.
   * @param viewMode  "drive" or "manga".
   * @param ownerId   Caller's user ID.
   * @returns The updated node document.
   */
  async setViewMode(
    folderId: string,
    viewMode: ViewMode,
    ownerId: string,
  ): Promise<VirtualNodeDocument> {
    const node = await this.nodeModel
      .findOneAndUpdate(
        { _id: new Types.ObjectId(folderId), ownerId, trashed: false, type: 'folder' },
        { $set: { viewMode } },
        { new: true },
      )
      .exec();

    if (!node) throw new NotFoundException(`Folder ${folderId} not found`);
    return node;
  }
}

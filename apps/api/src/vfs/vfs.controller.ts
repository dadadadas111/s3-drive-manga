/**
 * @file vfs.controller.ts
 * @description REST controller for the Virtual File System.
 * Exposes CRUD operations for nodes and the viewMode toggle.
 *
 * All routes are protected by JwtGuard (applied at the module level).
 * The authenticated user ID is extracted from the JWT payload via @User().
 */

import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { VfsService } from './vfs.service';
import { CreateNodeDto } from './dto/create-node.dto';
import { SetViewModeDto } from './dto/set-view-mode.dto';
import { JwtGuard } from '../auth/jwt.guard';

/**
 * Minimal decorator to pull the user object set by JwtGuard onto the request.
 * A full implementation would live in a shared decorators file.
 */
import { createParamDecorator, ExecutionContext } from '@nestjs/common';
const User = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest<{ user: { sub: string } }>();
  return request.user;
});

@ApiTags('vfs')
@ApiBearerAuth('jwt')
@UseGuards(JwtGuard)
@Controller('vfs')
export class VfsController {
  constructor(private readonly vfsService: VfsService) {}

  /**
   * Creates a new file or folder node in the virtual tree.
   *
   * @param dto   Validated creation payload.
   * @param user  Authenticated user from JWT.
   * @returns The created VirtualNode document.
   */
  @Post()
  @ApiOperation({ summary: 'Create a file or folder node' })
  async create(
    @Body() dto: CreateNodeDto,
    @User() user: { sub: string },
  ) {
    return this.vfsService.createNode(dto, user.sub);
  }

  /**
   * Lists the immediate children of a folder.
   *
   * @param folderId  Optional folder ID; omit to list root-level nodes.
   * @param user      Authenticated user.
   */
  @Get('children')
  @ApiOperation({ summary: 'List children of a folder (or root)' })
  @ApiQuery({ name: 'folderId', required: false })
  async listChildren(
    @Query('folderId') folderId: string | undefined,
    @User() user: { sub: string },
  ) {
    return this.vfsService.listChildren(folderId ?? null, user.sub);
  }

  /**
   * Returns the breadcrumb path from root to a given node.
   *
   * @param id    Node ObjectId.
   * @param user  Authenticated user.
   */
  @Get(':id/path')
  @ApiOperation({ summary: 'Resolve breadcrumb path to a node' })
  async getPath(
    @Param('id') id: string,
    @User() user: { sub: string },
  ) {
    return this.vfsService.pathTo(id, user.sub);
  }

  /**
   * Moves a node to a new parent folder.
   *
   * @param id    Node ObjectId to move.
   * @param body  `{ newParentId: string }` — destination folder ID.
   * @param user  Authenticated user.
   */
  @Patch(':id/move')
  @ApiOperation({ summary: 'Move a node to a new parent folder' })
  async move(
    @Param('id') id: string,
    @Body() body: { newParentId: string },
    @User() user: { sub: string },
  ) {
    return this.vfsService.moveNode(id, body.newParentId, user.sub);
  }

  /**
   * Sets the viewMode of a folder node, activating or deactivating the
   * manga reader for that folder.
   *
   * @param id   Folder ObjectId.
   * @param dto  `{ viewMode: 'drive' | 'manga' }`.
   * @param user Authenticated user.
   */
  @Patch(':id/view-mode')
  @ApiOperation({ summary: "Toggle a folder's view mode (drive | manga)" })
  async setViewMode(
    @Param('id') id: string,
    @Body() dto: SetViewModeDto,
    @User() user: { sub: string },
  ) {
    return this.vfsService.setViewMode(id, dto.viewMode, user.sub);
  }

  /**
   * Records the thumbnail S3 key for a file node.
   * Intended to be called by the thumbnail worker after it writes the
   * resized image to S3 (e.g. a Lambda subscribed to ObjectCreated events).
   *
   * @param id    File node ObjectId.
   * @param body  `{ thumbKey: string }` — the S3 key of the generated thumbnail.
   * @param user  Authenticated user (must own the node).
   */
  @Patch(':id/thumb-key')
  @ApiOperation({ summary: 'Set the thumbnail S3 key for a file node (worker callback)' })
  async setThumbKey(
    @Param('id') id: string,
    @Body() body: { thumbKey: string },
    @User() user: { sub: string },
  ) {
    return this.vfsService.setThumbKey(id, body.thumbKey, user.sub);
  }

  /**
   * Soft-deletes a node and all its descendants.
   * S3 objects are not deleted immediately — a separate cleanup job handles that.
   *
   * @param id   Node ObjectId.
   * @param user Authenticated user.
   */
  @Delete(':id')
  @ApiOperation({ summary: 'Trash a node (soft delete)' })
  async trash(
    @Param('id') id: string,
    @User() user: { sub: string },
  ) {
    await this.vfsService.trashNode(id, user.sub);
    return { trashed: true };
  }

  /**
   * Restores a previously trashed node and its descendants.
   * The node reappears in the folder it was in before trashing.
   *
   * @param id   Node ObjectId.
   * @param user Authenticated user.
   */
  @Patch(':id/restore')
  @ApiOperation({ summary: 'Restore a trashed node' })
  async restore(
    @Param('id') id: string,
    @User() user: { sub: string },
  ) {
    await this.vfsService.restoreNode(id, user.sub);
    return { restored: true };
  }

  /**
   * Lists top-level trashed nodes for the authenticated user.
   * Descendants of listed nodes are not returned to avoid redundancy.
   *
   * @param user  Authenticated user.
   * @returns Array of the most-recently-trashed root nodes.
   */
  @Get('trash')
  @ApiOperation({ summary: 'List trashed nodes' })
  async listTrash(@User() user: { sub: string }) {
    return this.vfsService.listTrashed(user.sub);
  }
}

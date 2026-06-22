/**
 * @file share.controller.ts
 * @description REST controller for share link management and resolution.
 *
 * Protected endpoints (require JWT):
 *   POST   /share              — create a share link for a node
 *   GET    /share              — list your share links
 *   DELETE /share/:id          — revoke a share link
 *
 * Public endpoint (no JWT):
 *   GET    /share/:token/node  — resolve a token to its VFS node
 */

import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
  createParamDecorator,
  ExecutionContext,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { ShareService } from './share.service';
import { JwtGuard } from '../auth/jwt.guard';

const User = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest<{ user: { sub: string } }>();
  return request.user;
});

// ── DTOs ──────────────────────────────────────────────────────────────────────

class CreateShareLinkDto {
  @IsString() @IsNotEmpty() nodeId!: string;
  @IsOptional() @IsString() label?: string;
}

// ── Controller ────────────────────────────────────────────────────────────────

@ApiTags('share')
@Controller('share')
export class ShareController {
  constructor(private readonly shareService: ShareService) {}

  /**
   * Creates a public share link for a VFS node (file or folder).
   * The caller must own the node.
   *
   * @param dto   `{ nodeId, label? }`
   * @param user  Authenticated user (from JWT).
   * @returns The created ShareLink including the public token.
   */
  @Post()
  @UseGuards(JwtGuard)
  @ApiBearerAuth('jwt')
  @ApiOperation({ summary: 'Create a share link for a file or folder' })
  async create(
    @Body() dto: CreateShareLinkDto,
    @User() user: { sub: string },
  ) {
    return this.shareService.createShareLink(dto.nodeId, user.sub, dto.label);
  }

  /**
   * Lists all non-revoked share links created by the authenticated user.
   *
   * @param user  Authenticated user.
   * @returns Array of ShareLinkResult objects.
   */
  @Get()
  @UseGuards(JwtGuard)
  @ApiBearerAuth('jwt')
  @ApiOperation({ summary: 'List your active share links' })
  async list(@User() user: { sub: string }) {
    return this.shareService.listByOwner(user.sub);
  }

  /**
   * Resolves a share token to the underlying VFS node.
   * This endpoint is intentionally public — no auth required.
   *
   * SECURITY NOTE (fixed in next commit): the token is a plain UUID with no
   * expiry. Any leaked URL is valid forever until manually revoked.
   *
   * @param token  The public token from the share URL.
   * @returns The VirtualNode document the token points to.
   */
  @Get(':token/node')
  @ApiOperation({ summary: 'Resolve a share token to its VFS node (public)' })
  async resolve(@Param('token') token: string) {
    return this.shareService.resolveToken(token);
  }

  /**
   * Revokes a share link. Subsequent calls to resolve the token return 410 Gone.
   *
   * @param id    ObjectId string of the ShareLink document.
   * @param user  Authenticated user.
   */
  @Delete(':id')
  @UseGuards(JwtGuard)
  @ApiBearerAuth('jwt')
  @ApiOperation({ summary: 'Revoke a share link' })
  async revoke(
    @Param('id') id: string,
    @User() user: { sub: string },
  ) {
    await this.shareService.revokeShareLink(id, user.sub);
    return { revoked: true };
  }
}

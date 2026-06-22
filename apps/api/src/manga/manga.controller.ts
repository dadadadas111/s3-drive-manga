/**
 * @file manga.controller.ts
 * @description Controller for the manga reader route.
 * A folder must have viewMode: "manga" (set via PATCH /vfs/:id/view-mode)
 * before these endpoints return data.
 */

import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { MangaService } from './manga.service';
import { JwtGuard } from '../auth/jwt.guard';
import { createParamDecorator, ExecutionContext } from '@nestjs/common';

const User = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest<{ user: { sub: string } }>();
  return request.user;
});

@ApiTags('manga')
@ApiBearerAuth('jwt')
@UseGuards(JwtGuard)
@Controller('manga')
export class MangaController {
  constructor(private readonly mangaService: MangaService) {}

  /**
   * Returns a paginated batch of presigned image URLs for a manga folder.
   *
   * Pass `?cursor=<last_s3Key>` to advance to the next page.
   * The response includes `nextCursor` (for the next page call) and
   * `prefetchCursor` (two pages ahead — fire a background request against this
   * cursor while the user reads the current page to eliminate loading stalls).
   *
   * @param folderId  VFS folder ObjectId with viewMode: manga.
   * @param cursor    Optional: last s3Key from the previous page.
   * @param user      Authenticated user.
   */
  @Get(':folderId/page')
  @ApiOperation({
    summary: 'Get a page of presigned image URLs for a manga folder',
    description:
      'Returns MANGA_PAGE_SIZE signed GET URLs in s3Key order. ' +
      'Use nextCursor for the next page; prefetchCursor to warm the page after.',
  })
  @ApiQuery({ name: 'cursor', required: false, description: 'Last s3Key from previous page' })
  async getPage(
    @Param('folderId') folderId: string,
    @Query('cursor') cursor: string | undefined,
    @User() user: { sub: string },
  ) {
    return this.mangaService.getPage(folderId, cursor, user.sub);
  }

  /**
   * Returns the user's stored reading progress for a folder.
   * The client uses the `lastS3Key` value as the cursor to resume reading.
   *
   * @param folderId  VFS folder ObjectId.
   * @param user      Authenticated user.
   */
  @Get(':folderId/progress')
  @ApiOperation({ summary: "Get the user's reading progress for a manga folder" })
  async getProgress(
    @Param('folderId') folderId: string,
    @User() user: { sub: string },
  ) {
    return this.mangaService.getProgress(folderId, user.sub);
  }
}

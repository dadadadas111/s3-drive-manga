/**
 * @file set-view-mode.dto.ts
 * @description DTO for the PATCH /vfs/:id/view-mode endpoint that toggles a
 * folder between drive view and manga-reader mode.
 */

import { IsEnum } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class SetViewModeDto {
  /**
   * Target view mode for the folder.
   * "manga" activates the paginated manga reader at GET /manga/:folderId/page.
   */
  @ApiProperty({ enum: ['drive', 'manga'], example: 'manga' })
  @IsEnum(['drive', 'manga'])
  viewMode!: 'drive' | 'manga';
}

/**
 * @file create-node.dto.ts
 * @description DTO for creating a new VirtualNode (file or folder).
 * Validated by the global ValidationPipe before reaching the controller.
 */

import {
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateNodeDto {
  /** Display name of the file or folder. */
  @ApiProperty({ example: 'One Piece Vol.1' })
  @IsString()
  @IsNotEmpty()
  name!: string;

  /** Whether this node is a file or a folder. */
  @ApiProperty({ enum: ['file', 'folder'] })
  @IsEnum(['file', 'folder'])
  type!: 'file' | 'folder';

  /**
   * ObjectId of the parent folder. Omit (or pass null) for root-level nodes.
   */
  @ApiPropertyOptional({ example: '665f1a2b3c4d5e6f7a8b9c0d' })
  @IsOptional()
  @IsMongoId()
  parentId?: string;

  /**
   * S3 object key — required for file nodes, omitted for folders.
   * Set by the server after the multipart upload completes.
   */
  @ApiPropertyOptional({ example: 'user123/abc-uuid.jpg' })
  @IsOptional()
  @IsString()
  s3Key?: string;

  /** MIME type of the file (e.g. "image/jpeg"). */
  @ApiPropertyOptional({ example: 'image/jpeg' })
  @IsOptional()
  @IsString()
  contentType?: string;

  /** File size in bytes. */
  @ApiPropertyOptional({ example: 1048576 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  size?: number;
}

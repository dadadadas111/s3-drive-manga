/**
 * @file upload.controller.ts
 * @description Three-endpoint controller for the S3 presigned multipart upload
 * handshake. No file bytes pass through this server.
 *
 * Endpoints:
 *   POST /upload/init        — start a multipart session
 *   POST /upload/part-url    — get a presigned PUT URL for one chunk
 *   POST /upload/complete    — assemble parts + persist VFS node
 */

import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { UploadService } from './upload.service';
import { JwtGuard } from '../auth/jwt.guard';
import { createParamDecorator, ExecutionContext } from '@nestjs/common';

const User = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest<{ user: { sub: string } }>();
  return request.user;
});

// ── Request DTOs ─────────────────────────────────────────────────────────────

class InitUploadDto {
  @IsString() @IsNotEmpty() filename!: string;
  @IsString() @IsNotEmpty() contentType!: string;
  @IsOptional() @IsString() parentId?: string;
}

class PartUrlDto {
  @IsString() @IsNotEmpty() s3Key!: string;
  @IsString() @IsNotEmpty() uploadId!: string;
  @IsNumber() @Min(1) partNumber!: number;
}

class CompletedPartDto {
  @IsNumber() @Min(1) PartNumber!: number;
  @IsString() @IsNotEmpty() ETag!: string;
}

class CompleteUploadDto {
  @IsString() @IsNotEmpty() s3Key!: string;
  @IsString() @IsNotEmpty() uploadId!: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => CompletedPartDto) parts!: CompletedPartDto[];
  @IsString() @IsNotEmpty() filename!: string;
  @IsString() @IsNotEmpty() contentType!: string;
  @IsNumber() @Min(0) size!: number;
  @IsOptional() @IsString() parentId?: string;
}

// ── Controller ────────────────────────────────────────────────────────────────

@ApiTags('upload')
@ApiBearerAuth('jwt')
@UseGuards(JwtGuard)
@Controller('upload')
export class UploadController {
  constructor(private readonly uploadService: UploadService) {}

  /**
   * Initiates a multipart upload session.
   * Returns the uploadId and s3Key that must accompany all subsequent calls.
   *
   * @param dto   `{ filename, contentType, parentId? }`
   * @param user  Authenticated user.
   */
  @Post('init')
  @ApiOperation({ summary: 'Start a multipart upload session' })
  async init(@Body() dto: InitUploadDto, @User() user: { sub: string }) {
    return this.uploadService.initUpload(dto.filename, dto.contentType, user.sub);
  }

  /**
   * Returns a presigned PUT URL for one chunk of the upload.
   * The browser PUTs the chunk bytes directly to this URL.
   *
   * @param dto  `{ s3Key, uploadId, partNumber }`
   */
  @Post('part-url')
  @ApiOperation({ summary: 'Get a presigned PUT URL for one upload chunk' })
  async partUrl(@Body() dto: PartUrlDto) {
    const url = await this.uploadService.getPartUrl(dto.s3Key, dto.uploadId, dto.partNumber);
    return { url };
  }

  /**
   * Completes the multipart upload and creates the VFS node.
   * Must be called after every chunk has been successfully PUT to S3.
   *
   * @param dto   Full completion payload including the ETags collected from S3.
   * @param user  Authenticated user.
   */
  @Post('complete')
  @ApiOperation({ summary: 'Complete multipart upload + create VFS node' })
  async complete(@Body() dto: CompleteUploadDto, @User() user: { sub: string }) {
    return this.uploadService.completeUpload(
      dto.s3Key,
      dto.uploadId,
      dto.parts,
      dto.filename,
      dto.contentType,
      dto.size,
      dto.parentId,
      user.sub,
    );
  }
}

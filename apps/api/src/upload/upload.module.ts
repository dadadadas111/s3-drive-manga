/**
 * @file upload.module.ts
 * @description NestJS feature module for the multipart upload workflow.
 * Imports StorageModule and VfsModule so UploadService can orchestrate both.
 */

import { Module } from '@nestjs/common';
import { UploadService } from './upload.service';
import { UploadController } from './upload.controller';
import { StorageModule } from '../storage/storage.module';
import { VfsModule } from '../vfs/vfs.module';

@Module({
  imports: [StorageModule, VfsModule],
  providers: [UploadService],
  controllers: [UploadController],
})
export class UploadModule {}

/**
 * @file storage.module.ts
 * @description NestJS module that provides StorageService to the rest of the
 * application. The S3 client is constructed once and injected.
 */

import { Module } from '@nestjs/common';
import { StorageService } from './storage.service';

@Module({
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}

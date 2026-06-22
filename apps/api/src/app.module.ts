/**
 * @file app.module.ts
 * @description Root NestJS module. Wires together Mongoose (MongoDB),
 * the VFS, Upload, Manga, and Auth feature modules.
 */

import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { StorageModule } from './storage/storage.module';
import { VfsModule } from './vfs/vfs.module';
import { UploadModule } from './upload/upload.module';
import { MangaModule } from './manga/manga.module';
import { AuthModule } from './auth/auth.module';
import { ShareModule } from './share/share.module';

@Module({
  imports: [
    // IMPL: connection string pulled from environment; replica set required for
    // multi-document transactions used in VFS move operations.
    MongooseModule.forRoot(process.env.MONGODB_URI ?? 'mongodb://localhost:27017/s3drive'),
    StorageModule,
    VfsModule,
    UploadModule,
    MangaModule,
    AuthModule,
    ShareModule,
  ],
})
export class AppModule {}

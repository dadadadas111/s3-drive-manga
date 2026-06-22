/**
 * @file manga.module.ts
 * @description NestJS feature module for the manga reader.
 * Registers both Mongoose models needed by MangaService.
 */

import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { MangaService } from './manga.service';
import { MangaController } from './manga.controller';
import { VirtualNode, VirtualNodeSchema } from '../vfs/schemas/virtual-node.schema';
import { ReadingProgress, ReadingProgressSchema } from './schemas/reading-progress.schema';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: VirtualNode.name, schema: VirtualNodeSchema },
      { name: ReadingProgress.name, schema: ReadingProgressSchema },
    ]),
    StorageModule,
  ],
  providers: [MangaService],
  controllers: [MangaController],
})
export class MangaModule {}

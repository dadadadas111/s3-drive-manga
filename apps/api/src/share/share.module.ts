/**
 * @file share.module.ts
 * @description NestJS module for the share-link feature.
 * Registers Mongoose models for ShareLink and VirtualNode (the latter is
 * needed so ShareService can verify node ownership).
 */

import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ShareService } from './share.service';
import { ShareController } from './share.controller';
import { ShareLink, ShareLinkSchema } from './schemas/share-link.schema';
import { VirtualNode, VirtualNodeSchema } from '../vfs/schemas/virtual-node.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ShareLink.name, schema: ShareLinkSchema },
      { name: VirtualNode.name, schema: VirtualNodeSchema },
    ]),
  ],
  providers: [ShareService],
  controllers: [ShareController],
  exports: [ShareService],
})
export class ShareModule {}

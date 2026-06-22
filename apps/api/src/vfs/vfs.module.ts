/**
 * @file vfs.module.ts
 * @description NestJS module for the Virtual File System feature.
 * Registers the Mongoose model and wires up the service and controller.
 */

import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { VfsService } from './vfs.service';
import { VfsController } from './vfs.controller';
import { VirtualNode, VirtualNodeSchema } from './schemas/virtual-node.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: VirtualNode.name, schema: VirtualNodeSchema },
    ]),
  ],
  providers: [VfsService],
  controllers: [VfsController],
  exports: [VfsService],
})
export class VfsModule {}

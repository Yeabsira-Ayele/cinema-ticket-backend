import { Module } from '@nestjs/common';
import { ContentController } from './content.controller.js';
import { ContentService } from './content.service.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { FilesModule } from '../files/files.module.js';

@Module({
  imports: [PrismaModule, FilesModule],
  controllers: [ContentController],
  providers: [ContentService],
})
export class ContentModule {}

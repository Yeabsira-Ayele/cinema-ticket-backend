import { Module } from '@nestjs/common';
import { AuditoriumsController } from './auditoriums.controller.js';
import { AuditoriumsService } from './auditoriums.service.js';
import { PrismaModule } from '../prisma/prisma.module.js';

@Module({
  imports: [PrismaModule],
  controllers: [AuditoriumsController],
  providers: [AuditoriumsService],
})
export class AuditoriumsModule {}

import { Module } from '@nestjs/common';
import { AuditoriumClosuresController } from './auditorium-closures.controller.js';
import { AuditoriumClosuresService } from './auditorium-closures.service.js';
import { AuditoriumsController } from './auditoriums.controller.js';
import { AuditoriumsService } from './auditoriums.service.js';
import { PrismaModule } from '../prisma/prisma.module.js';

@Module({
  imports: [PrismaModule],
  controllers: [AuditoriumsController, AuditoriumClosuresController],
  providers: [AuditoriumsService, AuditoriumClosuresService],
})
export class AuditoriumsModule {}

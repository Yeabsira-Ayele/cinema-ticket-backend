import { Module } from '@nestjs/common';
import { AuditoriumsController } from './auditoriums.controller.js';
import { AuditoriumsService } from './auditoriums.service.js';

@Module({
  controllers: [AuditoriumsController],
  providers: [AuditoriumsService],
})
export class AuditoriumsModule {}

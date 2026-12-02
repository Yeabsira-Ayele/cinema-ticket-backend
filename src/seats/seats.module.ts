import { Module } from '@nestjs/common';
import {
  AuditoriumSeatsController,
  SeatCategoriesController,
} from './seats.controller.js';
import { SeatsService } from './seats.service.js';
import { PrismaModule } from '../prisma/prisma.module.js';

@Module({
  imports: [PrismaModule],
  controllers: [SeatCategoriesController, AuditoriumSeatsController],
  providers: [SeatsService],
})
export class SeatsModule {}

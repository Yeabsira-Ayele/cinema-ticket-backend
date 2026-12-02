import { Module } from '@nestjs/common';
import { BookingsController } from './bookings.controller.js';
import { BookingsService } from './bookings.service.js';
import { SeatHoldService } from './seat-hold.service.js';

@Module({
  controllers: [BookingsController],
  providers: [BookingsService, SeatHoldService],
})
export class BookingsModule {}

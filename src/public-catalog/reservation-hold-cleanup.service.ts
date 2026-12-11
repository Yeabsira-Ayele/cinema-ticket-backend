import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class ReservationHoldCleanupService {
  constructor(private readonly prisma: PrismaService) {}

  @Cron(CronExpression.EVERY_10_SECONDS)
  async releaseExpiredHolds(): Promise<void> {
    await this.prisma.$executeRaw(Prisma.sql`
      WITH expired_reservations AS (
        UPDATE reservations reservation
        SET
          status = 'cancelled',
          cancel_reason = 'hold_expired',
          cancelled_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE reservation.status = 'pending_payment'
          AND reservation.cancelled_at IS NULL
          AND reservation.reservation_token_expires_at <= CURRENT_TIMESTAMP
        RETURNING reservation.id
      )
      UPDATE show_seats show_seat
      SET
        state = 'available',
        reservation_id = NULL,
        hold_expires_at = NULL,
        updated_at = CURRENT_TIMESTAMP
      FROM expired_reservations
      WHERE show_seat.reservation_id = expired_reservations.id
        AND show_seat.state = 'held'
        AND show_seat.hold_expires_at IS NOT NULL
        AND show_seat.hold_expires_at <= CURRENT_TIMESTAMP
    `);
  }
}

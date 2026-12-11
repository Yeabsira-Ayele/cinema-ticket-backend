import {
  Controller,
  Body,
  Get,
  Header,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  StreamableFile,
  UseFilters,
  UseGuards,
  Res,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public } from '../common/decorators/public.decorator.js';
import { CatalogExceptionFilter } from '../common/filters/catalog-exception.filter.js';
import {
  PublicEventListQueryDto,
  PublicPaginationQueryDto,
} from './dto/public-catalog-query.dto.js';
import { CreateReservationDto } from './dto/create-reservation.dto.js';
import { PublicCatalogService } from './public-catalog.service.js';

@Public()
@UseGuards(ThrottlerGuard)
@UseFilters(CatalogExceptionFilter)
@Controller('public')
export class PublicCatalogController {
  constructor(private readonly catalog: PublicCatalogService) {}

  @Get('cinema')
  getCinema() {
    return this.catalog.getCinema();
  }

  @Get('event-types')
  getEventTypes() {
    return this.catalog.getEventTypes();
  }

  @Get('events')
  listEvents(@Query() query: PublicEventListQueryDto) {
    return this.catalog.listEvents(query);
  }

  @Get('events/:eventId/poster')
  @Header('Cache-Control', 'public, max-age=5, must-revalidate')
  @Header('X-Content-Type-Options', 'nosniff')
  async getEventPoster(
    @Param('eventId', new ParseUUIDPipe()) eventId: string,
  ) {
    const poster = await this.catalog.getEventPoster(eventId);
    return new StreamableFile(poster.bytes, {
      type: poster.mimeType,
      disposition: 'inline',
    });
  }

  @Get('events/:eventId')
  getEvent(@Param('eventId', new ParseUUIDPipe()) eventId: string) {
    return this.catalog.getEvent(eventId);
  }

  @Get('events/:eventId/shows')
  listEventShows(
    @Param('eventId', new ParseUUIDPipe()) eventId: string,
    @Query() query: PublicPaginationQueryDto,
  ) {
    return this.catalog.listEventShows(eventId, query);
  }

  @Get('shows/:showId')
  getShow(@Param('showId', new ParseUUIDPipe()) showId: string) {
    return this.catalog.getShow(showId);
  }

  @Get('shows/:showId/seats')
  @Header('Cache-Control', 'no-store')
  getShowSeats(@Param('showId', new ParseUUIDPipe()) showId: string) {
    return this.catalog.getShowSeats(showId);
  }

  @Post('shows/:showId/reservations')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async createReservation(
    @Param('showId', new ParseUUIDPipe()) showId: string,
    @Body() body: CreateReservationDto,
    @Headers('accept-language') acceptLanguage?: string,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Res({ passthrough: true }) response?: Response,
  ) {
    const outcome = await this.catalog.createReservation(
      showId,
      body,
      acceptLanguage,
      idempotencyKey,
    );
    if (outcome.replay) {
      response?.setHeader('Idempotent-Replay', 'true');
    }
    return outcome.body;
  }

  @Get('reservations/:reservationId')
  @Header('Cache-Control', 'no-store')
  getReservation(
    @Param('reservationId', new ParseUUIDPipe()) reservationId: string,
    @Headers('x-reservation-token') reservationToken?: string,
  ) {
    return this.catalog.getReservation(reservationId, reservationToken);
  }
}


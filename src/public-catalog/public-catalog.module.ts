import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PublicCatalogController } from './public-catalog.controller.js';
import { PublicCatalogService } from './public-catalog.service.js';
import { FilesModule } from '../files/files.module.js';
import { ReservationHoldCleanupService } from './reservation-hold-cleanup.service.js';

@Module({
  imports: [
    PrismaModule,
    FilesModule,
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          ttl: 60_000,
          limit: config.get<number>('PUBLIC_RATE_LIMIT', 120),
        },
      ],
    }),
  ],
  controllers: [PublicCatalogController],
  providers: [PublicCatalogService, ReservationHoldCleanupService],
})
export class PublicCatalogModule {}


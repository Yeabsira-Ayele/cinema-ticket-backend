import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AdminUsersModule } from './admin-users/admin-users.module.js';
import { AdminModule } from './admin/admin.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AuditoriumsModule } from './auditoriums/auditoriums.module.js';
import { BookingsModule } from './bookings/bookings.module.js';
import { CheckInModule } from './check-in/check-in.module.js';
import { ContentModule } from './content/content.module.js';
import { configurationValidationSchema } from './config/configuration.js';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard.js';
import { RolesGuard } from './common/guards/roles.guard.js';
import { CsrfGuard } from './common/guards/csrf.guard.js';
import { HealthModule } from './health/health.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { PublicCatalogModule } from './public-catalog/public-catalog.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { SchedulesModule } from './schedules/schedules.module.js';
import { SeatsModule } from './seats/seats.module.js';
import { TicketsModule } from './tickets/tickets.module.js';
import { AuditInterceptor } from './audit/audit.interceptor.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: configurationValidationSchema,
    }),
    ScheduleModule.forRoot(),
    PrismaModule,
    AuthModule,
    AdminUsersModule,
    AuditModule,
    AdminModule,
    ContentModule,
    SchedulesModule,
    AuditoriumsModule,
    SeatsModule,
    BookingsModule,
    PaymentsModule,
    PublicCatalogModule,
    TicketsModule,
    CheckInModule,
    HealthModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
})
export class AppModule {}

import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
  UseFilters,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Audit } from '../audit/audit.decorator.js';
import { CatalogExceptionFilter } from '../common/filters/catalog-exception.filter.js';
import { CurrentAdmin } from '../common/decorators/current-admin.decorator.js';
import { Role } from '../common/constants/role.enum.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { paginated, success } from '../common/catalog/catalog-response.js';
import { EmptyBodyDto } from '../common/dto/empty-body.dto.js';
import type { AuthenticatedAdmin } from '../common/decorators/current-admin.decorator.js';
import { ContentService } from './content.service.js';
import {
  POSTER_MAX_BYTES,
  type UploadedPosterFile,
} from '../files/poster-upload.js';
import {
  CreateEventDto,
  EventListQueryDto,
  ReplacePricesDto,
  UpdateEventDto,
} from './dto/event.dto.js';
import {
  CreateEventTypeDto,
  EventTypeListQueryDto,
  UpdateEventTypeDto,
} from './dto/event-type.dto.js';

@Controller('admin')
@Roles(Role.ADMIN)
@UseFilters(CatalogExceptionFilter)
export class ContentController {
  constructor(private readonly contentService: ContentService) {}

  @Get('event-types')
  async listEventTypes(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Query() query: EventTypeListQueryDto,
  ) {
    const result = await this.contentService.listEventTypes(
      admin.cinemaId,
      query,
    );
    return paginated(result.items, query.page, query.pageSize, result.total);
  }

  @Post('event-types')
  @Audit('CREATE', 'event_type')
  async createEventType(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: CreateEventTypeDto,
  ) {
    return success(
      await this.contentService.createEventType(admin.cinemaId, dto),
    );
  }

  @Patch('event-types/:id')
  @Audit('UPDATE', 'event_type')
  async updateEventType(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEventTypeDto,
  ) {
    return success(
      await this.contentService.updateEventType(admin.cinemaId, id, dto),
    );
  }

  @Get('events')
  async listEvents(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Query() query: EventListQueryDto,
  ) {
    const result = await this.contentService.listEvents(admin.cinemaId, query);
    return paginated(result.items, query.page, query.pageSize, result.total);
  }

  @Post('events')
  @Audit('CREATE', 'event')
  async createEvent(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: CreateEventDto,
  ) {
    return success(
      await this.contentService.createEvent(admin.cinemaId, admin.id, dto),
    );
  }

  @Get('events/:id')
  async getEvent(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return success(await this.contentService.getEvent(admin.cinemaId, id));
  }

  @Get('events/:id/poster')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async getPoster(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const poster = await this.contentService.getAdminPoster(
      admin.cinemaId,
      id,
    );
    return new StreamableFile(poster.bytes, {
      type: poster.mimeType,
      disposition: 'inline',
    });
  }

  @Put('events/:id/poster')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: POSTER_MAX_BYTES } }),
  )
  @Audit('UPDATE', 'event_poster')
  async uploadPoster(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file?: UploadedPosterFile,
  ) {
    return success(
      await this.contentService.uploadPoster(admin.cinemaId, admin.id, id, file),
    );
  }

  @Patch('events/:id')
  @Audit('UPDATE', 'event')
  async updateEvent(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEventDto,
  ) {
    return success(
      await this.contentService.updateEvent(admin.cinemaId, id, dto),
    );
  }

  @Put('events/:id/prices')
  @Audit('UPDATE', 'event_prices')
  async replaceEventPrices(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplacePricesDto,
  ) {
    return success(
      await this.contentService.replaceEventPrices(
        admin.cinemaId,
        id,
        dto.prices,
      ),
    );
  }

  @Post('events/:id/publish')
  @HttpCode(200)
  @Audit('PUBLISH', 'event')
  async publishEvent(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() _body: EmptyBodyDto,
  ) {
    return success(await this.contentService.publishEvent(admin.cinemaId, id));
  }

  @Post('events/:id/unpublish')
  @HttpCode(200)
  @Audit('UNPUBLISH', 'event')
  async unpublishEvent(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() _body: EmptyBodyDto,
  ) {
    return success(
      await this.contentService.unpublishEvent(admin.cinemaId, id),
    );
  }
}

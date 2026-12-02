import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseFilters,
} from '@nestjs/common';
import { Audit } from '../audit/audit.decorator.js';
import { CurrentAdmin } from '../common/decorators/current-admin.decorator.js';
import type { AuthenticatedAdmin } from '../common/decorators/current-admin.decorator.js';
import { Role } from '../common/constants/role.enum.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { paginated, success } from '../common/catalog/catalog-response.js';
import { CatalogExceptionFilter } from '../common/filters/catalog-exception.filter.js';
import { CatalogListQueryDto } from '../common/dto/catalog-list-query.dto.js';
import { SeatsService } from './seats.service.js';
import {
  CreateSeatCategoryDto,
  ReplaceSeatsDto,
  SeatListQueryDto,
  UpdateSeatCategoryDto,
} from './dto/seat.dto.js';

@Controller('admin/seat-categories')
@Roles(Role.ADMIN)
@UseFilters(CatalogExceptionFilter)
export class SeatCategoriesController {
  constructor(private readonly seatsService: SeatsService) {}

  @Get()
  async list(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Query() query: CatalogListQueryDto,
  ) {
    const result = await this.seatsService.listCategories(
      admin.cinemaId,
      query,
    );
    return paginated(result.items, query.page, query.pageSize, result.total);
  }

  @Post()
  @Audit('CREATE', 'seat_category')
  async create(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: CreateSeatCategoryDto,
  ) {
    return success(
      await this.seatsService.createCategory(admin.cinemaId, dto),
    );
  }

  @Patch(':id')
  @Audit('UPDATE', 'seat_category')
  async update(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSeatCategoryDto,
  ) {
    return success(
      await this.seatsService.updateCategory(admin.cinemaId, id, dto),
    );
  }
}

@Controller('admin/auditoriums/:auditoriumId/seats')
@Roles(Role.ADMIN)
@UseFilters(CatalogExceptionFilter)
export class AuditoriumSeatsController {
  constructor(private readonly seatsService: SeatsService) {}

  @Get()
  async list(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('auditoriumId', ParseUUIDPipe) auditoriumId: string,
    @Query() query: SeatListQueryDto,
  ) {
    const result = await this.seatsService.listSeats(
      admin.cinemaId,
      auditoriumId,
      query,
    );
    return paginated(result.items, query.page, query.pageSize, result.total);
  }

  @Put()
  @Audit('UPDATE', 'auditorium_seats')
  async replace(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('auditoriumId', ParseUUIDPipe) auditoriumId: string,
    @Body() dto: ReplaceSeatsDto,
  ) {
    const result = await this.seatsService.replaceSeats(
      admin.cinemaId,
      auditoriumId,
      dto,
    );
    return success(result, { total: result.length });
  }
}

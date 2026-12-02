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
import { SchedulesService } from './schedules.service.js';
import {
  CreateShowDto,
  ShowListQueryDto,
  ShowPricesDto,
  UpdateShowDto,
} from './dto/show.dto.js';

@Controller('admin/shows')
@Roles(Role.ADMIN)
@UseFilters(CatalogExceptionFilter)
export class SchedulesController {
  constructor(private readonly schedulesService: SchedulesService) {}

  @Get()
  async list(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Query() query: ShowListQueryDto,
  ) {
    const result = await this.schedulesService.list(admin.cinemaId, query);
    return paginated(result.items, query.page, query.pageSize, result.total);
  }

  @Post()
  @Audit('CREATE', 'show')
  async create(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: CreateShowDto,
  ) {
    return success(
      await this.schedulesService.create(admin.cinemaId, admin.id, dto),
    );
  }

  @Get(':id')
  async get(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return success(await this.schedulesService.get(admin.cinemaId, id));
  }

  @Patch(':id')
  @Audit('UPDATE', 'show')
  async update(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateShowDto,
  ) {
    return success(
      await this.schedulesService.update(admin.cinemaId, id, dto),
    );
  }

  @Put(':id/prices')
  @Audit('UPDATE', 'show_prices')
  async replacePrices(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShowPricesDto,
  ) {
    return success(
      await this.schedulesService.replacePrices(
        admin.cinemaId,
        id,
        dto.prices,
      ),
    );
  }
}

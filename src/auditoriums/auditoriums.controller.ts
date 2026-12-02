import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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
import { AuditoriumsService } from './auditoriums.service.js';
import {
  AuditoriumListQueryDto,
  CreateAuditoriumDto,
  UpdateAuditoriumDto,
} from './dto/auditorium.dto.js';

@Controller('admin/auditoriums')
@Roles(Role.ADMIN)
@UseFilters(CatalogExceptionFilter)
export class AuditoriumsController {
  constructor(private readonly auditoriumsService: AuditoriumsService) {}

  @Get()
  async list(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Query() query: AuditoriumListQueryDto,
  ) {
    const result = await this.auditoriumsService.list(admin.cinemaId, query);
    return paginated(result.items, query.page, query.pageSize, result.total);
  }

  @Post()
  @Audit('CREATE', 'auditorium')
  async create(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: CreateAuditoriumDto,
  ) {
    return success(await this.auditoriumsService.create(admin.cinemaId, dto));
  }

  @Get(':id')
  async get(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return success(await this.auditoriumsService.get(admin.cinemaId, id));
  }

  @Patch(':id')
  @Audit('UPDATE', 'auditorium')
  async update(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAuditoriumDto,
  ) {
    return success(
      await this.auditoriumsService.update(admin.cinemaId, id, dto),
    );
  }
}

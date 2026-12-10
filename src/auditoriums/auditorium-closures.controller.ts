import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseFilters,
  Body,
} from '@nestjs/common';
import { Audit } from '../audit/audit.decorator.js';
import { CatalogExceptionFilter } from '../common/filters/catalog-exception.filter.js';
import { CurrentAdmin } from '../common/decorators/current-admin.decorator.js';
import type { AuthenticatedAdmin } from '../common/decorators/current-admin.decorator.js';
import { Role } from '../common/constants/role.enum.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { paginated, success } from '../common/catalog/catalog-response.js';
import { EmptyBodyDto } from '../common/dto/empty-body.dto.js';
import { CatalogListQueryDto } from '../common/dto/catalog-list-query.dto.js';
import { AuditoriumClosuresService } from './auditorium-closures.service.js';
import {
  AuditoriumClosureListQueryDto,
  CreateAuditoriumClosureDto,
} from './dto/auditorium-closure.dto.js';

@Controller('admin')
@Roles(Role.ADMIN)
@UseFilters(CatalogExceptionFilter)
export class AuditoriumClosuresController {
  constructor(
    private readonly auditoriumClosuresService: AuditoriumClosuresService,
  ) {}

  @Get('auditoriums/:auditoriumId/closures')
  async list(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('auditoriumId', ParseUUIDPipe) auditoriumId: string,
    @Query() query: AuditoriumClosureListQueryDto,
  ) {
    const result = await this.auditoriumClosuresService.list(
      admin.cinemaId,
      auditoriumId,
      query,
    );
    return paginated(result.items, query.page, query.pageSize, result.total);
  }

  @Get('closure-conflicts')
  async listConflicts(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Query() query: CatalogListQueryDto,
  ) {
    const result = await this.auditoriumClosuresService.listConflicts(
      admin.cinemaId,
      query,
    );
    return paginated(result.items, query.page, query.pageSize, result.total);
  }

  @Post('auditoriums/:auditoriumId/closures')
  @Audit('CREATE', 'auditorium_closure')
  async create(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('auditoriumId', ParseUUIDPipe) auditoriumId: string,
    @Body() dto: CreateAuditoriumClosureDto,
  ) {
    return success(
      await this.auditoriumClosuresService.create(
        admin.cinemaId,
        auditoriumId,
        admin.id,
        dto,
      ),
    );
  }

  @Patch('auditorium-closures/:id')
  @Audit('UPDATE', 'auditorium_closure')
  async endEarly(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() _body: EmptyBodyDto,
  ) {
    return success(
      await this.auditoriumClosuresService.endEarly(admin.cinemaId, id),
    );
  }
}

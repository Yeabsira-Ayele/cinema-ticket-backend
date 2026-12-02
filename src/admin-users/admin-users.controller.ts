import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { Audit } from '../audit/audit.decorator.js';
import { Role } from '../common/constants/role.enum.js';
import { CurrentAdmin } from '../common/decorators/current-admin.decorator.js';
import type { AuthenticatedAdmin } from '../common/decorators/current-admin.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import { AdminUsersService } from './admin-users.service.js';
import { CreateAdminUserDto } from './dto/create-admin-user.dto.js';
import { ResetAdminPasswordDto } from './dto/reset-admin-password.dto.js';
import { UpdateAdminUserDto } from './dto/update-admin-user.dto.js';

@Controller('admin-users')
@Roles(Role.ADMIN)
export class AdminUsersController {
  constructor(private readonly adminUsersService: AdminUsersService) {}

  @Post()
  @Audit('admin-user.create', 'AdminUser')
  create(@Body() dto: CreateAdminUserDto) {
    return this.adminUsersService.create(dto);
  }

  @Get()
  findMany(@Query() query: PaginationQueryDto) {
    return this.adminUsersService.findMany(query);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAdminUserDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request,
  ) {
    return this.adminUsersService.update(id, dto, admin, req);
  }

  @Post(':id/reset-password')
  @Audit('admin-user.password_reset', 'AdminUser')
  resetPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResetAdminPasswordDto,
  ) {
    return this.adminUsersService.resetPassword(id, dto);
  }
}

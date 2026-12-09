import { Controller, Get, Query } from '@nestjs/common';
import { Role } from '../common/constants/role.enum.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { AuditQueryDto } from './dto/audit-query.dto.js';
import { AuditService } from './audit.service.js';

@Controller('audit-logs')
@Roles(Role.OWNER)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  findMany(@Query() query: AuditQueryDto) {
    return this.auditService.findMany(query);
  }
}

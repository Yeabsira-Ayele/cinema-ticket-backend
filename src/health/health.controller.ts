import { Controller, Get } from '@nestjs/common';
import { Role } from '../common/constants/role.enum.js';
import { Roles } from '../common/decorators/roles.decorator.js';

@Controller('health')
@Roles(Role.ADMIN)
export class HealthController {
  @Get()
  getHealth() {
    return { status: 'ok' };
  }
}

import { Controller } from '@nestjs/common';
import { Role } from '../common/constants/role.enum.js';
import { Roles } from '../common/decorators/roles.decorator.js';

@Controller('schedules')
@Roles(Role.ADMIN)
export class SchedulesController {}

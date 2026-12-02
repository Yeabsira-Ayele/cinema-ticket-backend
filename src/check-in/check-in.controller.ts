import { Controller } from '@nestjs/common';
import { Role } from '../common/constants/role.enum.js';
import { Roles } from '../common/decorators/roles.decorator.js';

@Controller('check-in')
@Roles(Role.ADMIN, Role.STAFF)
export class CheckInController {}

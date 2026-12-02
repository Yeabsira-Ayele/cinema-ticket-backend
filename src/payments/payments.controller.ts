import { Controller } from '@nestjs/common';
import { Role } from '../common/constants/role.enum.js';
import { Roles } from '../common/decorators/roles.decorator.js';

@Controller('payments')
@Roles(Role.ADMIN)
export class PaymentsController {}

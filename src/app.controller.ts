import { Controller, Get } from '@nestjs/common';
import { Role } from './common/constants/role.enum.js';
import { Roles } from './common/decorators/roles.decorator.js';
import { AppService } from './app.service.js';

@Controller()
@Roles(Role.ADMIN)
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }
}

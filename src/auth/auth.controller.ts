import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentAdmin } from '../common/decorators/current-admin.decorator.js';
import type { AuthenticatedAdmin } from '../common/decorators/current-admin.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
import { AuthService } from './auth.service.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { LoginDto } from './dto/login.dto.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Post('login')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const tokens = await this.authService.login(dto, req);
    this.setTokenCookies(response, tokens);
    return { authenticated: true };
  }

  @Post('refresh')
  @Public()
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const tokens = await this.authService.refresh(
      req.cookies?.refreshToken as string | undefined,
      req,
    );
    this.setTokenCookies(response, tokens);
    return { authenticated: true };
  }

  @Post('logout')
  async logout(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.authService.logout(admin, req);
    this.clearTokenCookies(response);
    return { loggedOut: true };
  }

  @Post('logout-all')
  async logoutAll(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.authService.logoutAll(admin, req);
    this.clearTokenCookies(response);
    return { loggedOut: true };
  }

  @Get('me')
  me(@CurrentAdmin() admin: AuthenticatedAdmin) {
    return {
      id: admin.id,
      username: admin.username,
      email: admin.email,
      role: admin.role,
    };
  }

  @Post('change-password')
  async changePassword(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: ChangePasswordDto,
    @Req() req: Request,
  ) {
    await this.authService.changePassword(admin, dto, req);
    return { passwordChanged: true };
  }

  private setTokenCookies(
    response: Response,
    tokens: {
      accessToken: string;
      refreshToken: string;
      accessTokenTtlSeconds: number;
      refreshTokenTtlSeconds: number;
    },
  ): void {
    const cookieOptions = {
      httpOnly: true,
      secure: this.config.get<boolean>('COOKIE_SECURE', true),
      sameSite: 'strict' as const,
      domain: this.config.get<string>('COOKIE_DOMAIN') || undefined,
    };
    response.cookie('accessToken', tokens.accessToken, {
      ...cookieOptions,
      path: '/',
      maxAge: tokens.accessTokenTtlSeconds * 1000,
    });
    response.cookie('refreshToken', tokens.refreshToken, {
      ...cookieOptions,
      path: '/auth',
      maxAge: tokens.refreshTokenTtlSeconds * 1000,
    });
  }

  private clearTokenCookies(response: Response): void {
    const cookieOptions = {
      httpOnly: true,
      secure: this.config.get<boolean>('COOKIE_SECURE', true),
      sameSite: 'strict' as const,
      domain: this.config.get<string>('COOKIE_DOMAIN') || undefined,
    };
    response.clearCookie('accessToken', { ...cookieOptions, path: '/' });
    response.clearCookie('refreshToken', { ...cookieOptions, path: '/auth' });
  }
}

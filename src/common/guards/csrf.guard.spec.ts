import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CsrfGuard } from './csrf.guard.js';

describe('CsrfGuard', () => {
  const guard = new CsrfGuard({
    get: () => 'https://admin.example.com',
  } as unknown as ConfigService);

  function contextFor(
    method: string,
    origin?: string,
    cookies: Record<string, string> = {},
  ): ExecutionContext {
    const request = {
      method,
      cookies,
      get: (name: string) => (name === 'origin' ? origin : undefined),
    };
    return {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
  }

  it('allows cookie-authenticated mutations from an allowed origin', () => {
    expect(
      guard.canActivate(
        contextFor('POST', 'https://admin.example.com', {
          accessToken: 'present',
        }),
      ),
    ).toBe(true);
  });

  it('rejects state-changing requests from an untrusted origin', () => {
    expect(() =>
      guard.canActivate(
        contextFor('POST', 'https://untrusted.example'),
      ),
    ).toThrow(ForbiddenException);
  });

  it('does not require an Origin header from non-browser clients', () => {
    expect(
      guard.canActivate(
        contextFor('POST', undefined, { accessToken: 'present' }),
      ),
    ).toBe(true);
  });

  it('does not apply origin validation to safe methods', () => {
    expect(
      guard.canActivate(
        contextFor('GET', 'https://untrusted.example', {
          accessToken: 'present',
        }),
      ),
    ).toBe(true);
  });
});

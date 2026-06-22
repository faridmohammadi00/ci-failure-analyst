import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'crypto';
import { AppConfig } from '../config/configuration';
import { GithubSignatureGuard } from './github-signature.guard';

describe('GithubSignatureGuard', () => {
  const secret = 'test-webhook-secret';
  let guard: GithubSignatureGuard;

  const createContext = (rawBody: Buffer, signature?: string): ExecutionContext => {
    const request = {
      headers: signature ? { 'x-hub-signature-256': signature } : {},
      rawBody,
    };

    return {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as ExecutionContext;
  };

  const sign = (body: Buffer): string =>
    `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

  beforeEach(() => {
    const configService = {
      get: jest.fn().mockReturnValue(secret),
    } as unknown as ConfigService<AppConfig, true>;

    guard = new GithubSignatureGuard(configService);
  });

  it('allows requests with a valid signature', () => {
    const body = Buffer.from('{"action":"completed"}');
    const context = createContext(body, sign(body));

    expect(guard.canActivate(context)).toBe(true);
  });

  it('rejects requests with an invalid signature', () => {
    const body = Buffer.from('{"action":"completed"}');
    const context = createContext(body, 'sha256=deadbeef');

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('rejects requests without a signature header', () => {
    const body = Buffer.from('{"action":"completed"}');
    const context = createContext(body);

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('rejects requests without raw body', () => {
    const context = createContext(Buffer.alloc(0), 'sha256=abc');
    const request = context.switchToHttp().getRequest() as { rawBody?: Buffer };
    request.rawBody = undefined;

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });
});

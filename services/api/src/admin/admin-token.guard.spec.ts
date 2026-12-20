import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { AdminTokenGuard } from './admin-token.guard';

const ctx = (authorization?: string) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ headers: authorization ? { authorization } : {} }) }),
  }) as unknown as ExecutionContext;

describe('AdminTokenGuard', () => {
  const original = { ...process.env };
  afterEach(() => {
    process.env = { ...original };
  });

  const guardWith = (token?: string) => {
    process.env = { ...original, DATABASE_URL: 'postgres://x' };
    if (token === undefined) delete process.env.ADMIN_API_TOKEN;
    else process.env.ADMIN_API_TOKEN = token;
    return new AdminTokenGuard();
  };

  it('aceita o token certo', () => {
    expect(guardWith('segredo-123').canActivate(ctx('Bearer segredo-123'))).toBe(true);
    expect(guardWith('segredo-123').canActivate(ctx('bearer  segredo-123 '))).toBe(true);
  });

  it('recusa token errado, ausente ou sem Bearer', () => {
    const guard = guardWith('segredo-123');
    expect(() => guard.canActivate(ctx('Bearer outro'))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(ctx())).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(ctx('segredo-123'))).toThrow(UnauthorizedException);
  });

  it('sem token configurado, recusa tudo', () => {
    expect(() => guardWith().canActivate(ctx('Bearer qualquer'))).toThrow(UnauthorizedException);
    expect(() => guardWith('').canActivate(ctx('Bearer '))).toThrow(UnauthorizedException);
  });
});

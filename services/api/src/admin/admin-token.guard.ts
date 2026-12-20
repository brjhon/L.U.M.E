import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { loadEnv } from '../config/env';

const digest = (s: string) => createHash('sha256').update(s, 'utf8').digest();

/**
 * Protege as rotas /v1/admin com o ADMIN_API_TOKEN (Authorization: Bearer <token>).
 * Provisório: o login com papéis do Sprint 1 substitui este guard por PLATFORM_ADMIN.
 * Sem token configurado, recusa tudo (o admin fica fechado, nunca aberto).
 */
@Injectable()
export class AdminTokenGuard implements CanActivate {
  private readonly expected: Buffer | null;

  constructor() {
    const token = loadEnv().adminApiToken;
    this.expected = token ? digest(token) : null;
  }

  canActivate(context: ExecutionContext): boolean {
    const header = context.switchToHttp().getRequest<Request>().headers.authorization ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    // Compara hashes de tamanho fixo: o tempo não revela o token nem o tamanho dele.
    if (!this.expected || !match || !timingSafeEqual(digest(match[1].trim()), this.expected)) {
      throw new UnauthorizedException('Token de administrador ausente ou inválido');
    }
    return true;
  }
}

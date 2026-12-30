import { ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';

/**
 * For routes that work signed in or out. Sets req.user when the token is good,
 * and null for a guest.
 *
 * A bad or expired token reads as a guest, but can't write as one: the change
 * would land on a second identity while looking like it worked. That's a 401.
 */
@Injectable()
export class OptionalJwtAuthGuard extends AuthGuard('jwt') {
  handleRequest<TUser>(_err: unknown, user: TUser | false, _info: unknown, context: ExecutionContext): TUser {
    if (user) return user;
    const req = context.switchToHttp().getRequest<Request>();
    const sentToken = !!req.headers.authorization || /(?:^|;\s*)acadmate_token=/.test(req.headers.cookie ?? '');
    if (sentToken && req.method !== 'GET') throw new UnauthorizedException();
    return null as TUser;
  }
}

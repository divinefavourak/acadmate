import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * For routes that work signed in or out. Sets req.user when the token is good;
 * a missing, invalid or expired token means a guest (req.user = null), not a 401.
 */
@Injectable()
export class OptionalJwtAuthGuard extends AuthGuard('jwt') {
  handleRequest<TUser>(_err: unknown, user: TUser | false): TUser {
    return (user || null) as TUser;
  }
}

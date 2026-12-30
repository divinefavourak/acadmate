import { describe, expect, it } from '@jest/globals';
import { UnauthorizedException } from '@nestjs/common';
import { OptionalJwtAuthGuard } from './optional-jwt-auth.guard';

const run = (user: object | false, method: string, headers: object) =>
  new OptionalJwtAuthGuard().handleRequest(null, user, undefined, {
    switchToHttp: () => ({ getRequest: () => ({ method, headers }) }),
  } as never);

describe('OptionalJwtAuthGuard', () => {
  it('passes a signed-in user through, and lets a guest read and write', () => {
    expect(run({ id: 'ada' }, 'PUT', { authorization: 'Bearer ok' })).toEqual({ id: 'ada' });
    expect(run(false, 'GET', {})).toBeNull();
    expect(run(false, 'PUT', { cookie: 'theme=dark' })).toBeNull();
  });

  it.each([{ authorization: 'Bearer expired' }, { cookie: 'theme=dark; acadmate_token=expired' }])(
    'reads as a guest with a bad token, but refuses to write (%o)',
    (headers) => {
      expect(run(false, 'GET', headers)).toBeNull();
      expect(() => run(false, 'PUT', headers)).toThrow(UnauthorizedException);
    },
  );
});

import { createHmac } from 'node:crypto';

/**
 * A keyed hash of an IP address, for counting without storing the address.
 * It needs the server's secret, so the IPs can't be recovered by hashing every
 * possible address.
 */
export function ipHash(ip: string): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not set');
  return createHmac('sha256', secret).update(`ip:${ip}`).digest('base64url');
}

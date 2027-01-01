import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { KeyObject } from 'crypto';
import { loadPrivateKey } from './licence-file';

/** LICENCE_PRIVATE_KEY, which signs school licences and student passes. */
@Injectable()
export class SigningKey {
  private readonly logger = new Logger(SigningKey.name);
  private readonly key: KeyObject | null = this.read();

  get isReady(): boolean {
    return this.key !== null;
  }

  require(): KeyObject {
    if (!this.key) throw new ServiceUnavailableException('The apps aren’t set up on the server yet.');
    return this.key;
  }

  private read(): KeyObject | null {
    const value = process.env.LICENCE_PRIVATE_KEY;
    if (!value) return null;
    try {
      return loadPrivateKey(value);
    } catch {
      // Never log the value or the parser's message: it's the signing key.
      this.logger.error('LICENCE_PRIVATE_KEY can’t be read, so licences and app linking are off');
      return null;
    }
  }
}

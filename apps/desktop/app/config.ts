import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

declare const __API__: string;
declare const __LICENCE_KEY__: string;
declare const __RELEASES__: string;
declare const __RELEASE_KEY__: string;
/** Set when the app is built (build.mjs). The key is the public half, so it is not a secret. */
export const API = __API__;
export const LICENCE_KEY = __LICENCE_KEY__;
/** Where new versions are announced, and the public half of the key that signs them. Empty turns updates off. */
export const RELEASES = __RELEASES__;
export const RELEASE_KEY = __RELEASE_KEY__;

/** Shared by every Windows account on the PC. The installer makes it writable. */
export const FOLDER = process.env.ACADMATE_FOLDER ?? (process.platform === 'win32' ? join(process.env.ProgramData ?? 'C:\\ProgramData', 'Acadmate') : join(process.env.HOME ?? '.', '.acadmate'));

export interface Config {
  /** What this PC is for. Null until someone chooses. */
  mode: 'main' | 'student' | 'own' | null;
  /** The main PC a student PC last used, such as http://192.168.1.5:4700 */
  server: string | null;
}

const file = join(FOLDER, 'config.json');

export function readConfig(): Config {
  try {
    const c = JSON.parse(readFileSync(file, 'utf8'));
    return { mode: ['main', 'student', 'own'].includes(c.mode) ? c.mode : null, server: tidyServer(c.server) };
  } catch {
    return { mode: null, server: null };
  }
}

export function saveConfig(config: Config): void {
  mkdirSync(FOLDER, { recursive: true });
  writeFileSync(`${file}.new`, JSON.stringify(config));
  renameSync(`${file}.new`, file);
}

/** "192.168.1.5" or "http://main-pc:4700/" as an origin, or null. */
export function tidyServer(typed: unknown): string | null {
  if (typeof typed !== 'string' || !typed.trim()) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(typed.trim()) ? typed.trim() : `http://${typed.trim()}`);
    if (url.protocol !== 'http:' || url.username || !url.hostname) return null;
    // Nobody types the port, and 80 is never ours.
    return `http://${url.hostname}:${url.port || '4700'}`;
  } catch {
    return null;
  }
}

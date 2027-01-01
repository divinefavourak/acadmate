import { mkdirSync } from 'node:fs';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { answerSearches } from './discovery.ts';
import { serve } from './http.ts';
import { Licensing, type LicensingOptions } from './licensing.ts';
import { School } from './school.ts';

/** Fixed, so student PCs know where to look. The variable is for testing two at once. */
export const PORT = Number(process.env.ACADMATE_PORT) || 4700;
const CHECK_MS = 60 * 60_000;

export interface Running {
  school: School;
  server: Server;
  stop: () => Promise<void>;
}

/** Starts a school's main PC. `licence` may be a fixed number of computers while developing. */
export async function startSchool(o: { folder: string; ui: string; port?: number; licence: LicensingOptions | number }): Promise<Running> {
  mkdirSync(o.folder, { recursive: true });
  const port = o.port ?? PORT;
  const licensing = typeof o.licence === 'number' ? null : new Licensing(o.licence);
  const fixed = o.licence as number;
  const school = await School.open({
    file: join(o.folder, 'school.db'),
    computers: licensing ? licensing.computers : () => fixed,
    licensed: licensing?.licensed,
  });
  let server: Server | null = null;
  try {
    await licensing?.attach(school);
    const http = (server = serve(school, o.ui, licensing));
    await new Promise<void>((done, fail) => {
      http.once('error', fail);
      http.listen(port, done);
    });
    const searches = answerSearches(port, () => licensing?.view().school ?? '');
    const check = () => void licensing?.check().catch((err) => console.error('licence check failed', err));
    const first = setTimeout(check, 30_000);
    const checking = setInterval(check, CHECK_MS);
    const stop = async () => {
      clearTimeout(first);
      clearInterval(checking);
      searches.close();
      await new Promise<void>((done) => {
        http.close(() => done());
        http.closeAllConnections();
      });
      school.close();
    };
    return { school, server: http, stop };
  } catch (err) {
    // Also stops its once-a-second work, even if it never listened.
    server?.close();
    school.close();
    throw err;
  }
}

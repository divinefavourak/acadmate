/**
 * Runs the school server while developing, without a licence. Build apps/ui first.
 *
 *   npm run dev -- --data ./data --port 4700 --computers 40
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { startSchool } from './start.ts';

const { values } = parseArgs({
  options: {
    data: { type: 'string', default: 'data' },
    port: { type: 'string', default: '4700' },
    computers: { type: 'string', default: '40' },
    ui: { type: 'string', default: fileURLToPath(new URL('../../ui/dist', import.meta.url)) },
  },
});
const port = Number(values.port);
const computers = Number(values.computers);
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('--port must be between 1 and 65535.');
if (!Number.isInteger(computers) || computers < 1) throw new Error('--computers must be 1 or more.');
if (!existsSync(join(values.ui, 'index.html'))) throw new Error(`No screens in ${values.ui}. Run "npm run build" in apps/ui first.`);

const running = await startSchool({ folder: resolve(values.data), ui: values.ui, port, licence: computers });
console.log(`Open http://localhost:${port}/staff on this computer.`);
const stop = () => void running.stop().then(() => process.exit());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

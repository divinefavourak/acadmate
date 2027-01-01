import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';

/** Stays the same until Windows is installed again. Hashed, so the real id never leaves this PC. */
export function machineId(): string {
  const raw = process.platform === 'win32'
    ? /MachineGuid\s+REG_SZ\s+(\S+)/.exec(execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid', '/reg:64'], { encoding: 'utf8', windowsHide: true }))?.[1]
    : readFileSync('/etc/machine-id', 'utf8').trim();
  if (!raw) throw new Error('This computer has no machine id.');
  return createHash('sha256').update(`acadmate:${raw}`).digest('hex').slice(0, 40);
}

/** Where other PCs can reach this one. */
export const addresses = (): string[] =>
  Object.values(networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => a!.address);

/** Lets a student PC find the main PC without typing an address. */
import { createSocket, type Socket } from 'node:dgram';
import { hostname, networkInterfaces } from 'node:os';

export const DISCOVERY_PORT = 4701;
const QUESTION = 'acadmate?1';

export interface Found {
  address: string;
  port: number;
  school: string;
  pc: string;
}

export function answerSearches(port: number, school: () => string, listenOn = DISCOVERY_PORT): Socket {
  const socket = createSocket({ type: 'udp4', reuseAddr: true });
  socket.on('message', (message, from) => {
    if (message.toString() !== QUESTION) return;
    socket.send(JSON.stringify({ app: 'acadmate', port, school: school(), pc: hostname() }), from.port, from.address, () => {});
  });
  // Students can still type the address, so the exam goes on without this.
  socket.on('error', (err) => console.error('discovery', err.message));
  socket.bind(listenOn);
  return socket;
}

export function search(ms = 1500, port = DISCOVERY_PORT, addresses = ['255.255.255.255', ...broadcasts()]): Promise<Found[]> {
  return new Promise((done) => {
    const found = new Map<string, Found>();
    const socket = createSocket('udp4');
    const finish = () => {
      clearInterval(again);
      socket.close();
      done([...found.values()]);
    };
    const ask = () => {
      for (const address of addresses) socket.send(QUESTION, port, address, () => {});
    };
    const again = setInterval(ask, 500);
    socket.on('message', (message, from) => {
      try {
        const reply = JSON.parse(message.toString());
        if (reply?.app !== 'acadmate' || !Number.isInteger(reply.port) || reply.port < 1 || reply.port > 65_535) return;
        const pc = String(reply.pc).slice(0, 80);
        // The same PC may answer on several addresses.
        if (![...found.values()].some((f) => f.pc === pc && f.port === reply.port)) found.set(from.address, { address: from.address, port: reply.port, school: String(reply.school ?? '').slice(0, 150), pc });
      } catch {
        // Not ours.
      }
    });
    socket.on('error', () => {});
    socket.bind(0, () => {
      socket.setBroadcast(true);
      ask();
      setTimeout(finish, ms);
    });
  });
}

/** Windows sends 255.255.255.255 out of one network card only, so each network is asked too. */
function broadcasts(): string[] {
  return Object.values(networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => {
    const mask = a!.netmask.split('.').map(Number);
    return a!.address.split('.').map((n, i) => Number(n) | (~mask[i] & 255)).join('.');
  });
}

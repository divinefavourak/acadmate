import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';

/** The phone's own storage, which only this app can read. Text, or bytes as base64. */
export interface Files {
  /** Null when there is no such file. */
  read(path: string, kind: 'text' | 'bytes'): Promise<string | null>;
  write(path: string, data: string, kind: 'text' | 'bytes'): Promise<void>;
  move(from: string, to: string): Promise<void>;
  list(folder: string): Promise<string[]>;
}

const directory = Directory.Data;
const encoding = (kind: 'text' | 'bytes') => (kind === 'text' ? { encoding: Encoding.UTF8 } : {});

export const phoneFiles: Files = {
  async read(path, kind) {
    try {
      return (await Filesystem.readFile({ path, directory, ...encoding(kind) })).data as string;
    } catch (err) {
      // Missing is normal. Anything else must not look like an empty phone.
      const found = await Filesystem.stat({ path, directory }).then(() => true, () => false);
      if (found) throw err;
      return null;
    }
  },
  async write(path, data, kind) {
    await Filesystem.writeFile({ path, directory, data, recursive: true, ...encoding(kind) });
  },
  async move(from, to) {
    await Filesystem.rename({ from, to, directory, toDirectory: directory });
  },
  async list(path) {
    try {
      return (await Filesystem.readdir({ path, directory })).files.map((f) => f.name);
    } catch {
      return [];
    }
  },
};

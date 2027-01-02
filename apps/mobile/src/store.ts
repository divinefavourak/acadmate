import { toBase64, fromBase64 } from '../../core/src/bytes.ts';
import type { Attempt, AttemptSummary, PersonalStore, SavedPack } from '../../core/src/personal.ts';
import type { Files } from './files.ts';

/** An attempt without its questions, which are in a file of their own as they are large and never change. */
type Saved = Omit<Attempt, 'paper'>;

/**
 * Keeps the student's subjects and work in files. Android's own database can't read back
 * anything over 2 MB, and a subject or a mock with pictures can be larger than that.
 */
export async function fileStore(files: Files): Promise<PersonalStore> {
  /** The last write to each file, so two can't mix. */
  const writing = new Map<string, Promise<unknown>>();
  /** Files whose only good copy is the .new one, because the phone died before the move. */
  const unmoved = new Set<string>();

  /** Written beside the old one first, so a phone that dies halfway still has one of them whole. */
  function write(path: string, value: unknown): Promise<void> {
    const text = JSON.stringify(value);
    const turn = (writing.get(path) ?? Promise.resolve()).catch(() => {}).then(async () => {
      // Finished first, or the next line would write over it.
      if (unmoved.has(path)) await files.move(`${path}.new`, path);
      unmoved.delete(path);
      await files.write(`${path}.new`, text, 'text');
      await files.move(`${path}.new`, path);
    });
    writing.set(path, turn);
    return turn;
  }
  async function read<T>(path: string): Promise<T | null> {
    for (const name of [path, `${path}.new`]) {
      const text = await files.read(name, 'text');
      if (!text) continue;
      try {
        const value = JSON.parse(text) as T;
        if (name !== path) unmoved.add(path);
        return value;
      } catch {
        console.error('a damaged file was skipped', name);
      }
    }
    return null;
  }
  const names = async (folder: string) => [...new Set((await files.list(folder)).map((f) => f.replace(/\.new$/, '')))];

  const settings = new Map(Object.entries((await read<Record<string, string>>('settings.json')) ?? {}));
  const attempts = new Map<string, Saved>();
  for (const name of await names('attempts')) {
    const saved = await read<Saved>(`attempts/${name}`);
    if (saved) attempts.set(saved.id, saved);
  }

  const save = async ({ paper: _, ...rest }: Attempt) => {
    const saved = structured(rest);
    await write(`attempts/${saved.id}.json`, saved);
    attempts.set(saved.id, saved);
  };

  return {
    get: async (name) => settings.get(name) ?? null,
    set: async (name, value) => {
      const before = settings.get(name);
      settings.set(name, value);
      try {
        await write('settings.json', Object.fromEntries(settings));
      } catch (err) {
        if (before === undefined) settings.delete(name);
        else settings.set(name, before);
        throw err;
      }
    },

    packs: async () => {
      const found: SavedPack[] = [];
      for (const name of (await names('packs')).filter((n) => n.endsWith('.json'))) {
        const about = await read<{ subjectId: string; packId: string; kind: SavedPack['kind']; key: string; file: string }>(`packs/${name}`);
        const data = about && (await files.read(`packs/${about.file}`, 'bytes'));
        if (about && data) found.push({ subjectId: about.subjectId, packId: about.packId, kind: about.kind, key: fromBase64(about.key), data: fromBase64(data) });
      }
      return found;
    },
    putPack: async ({ subjectId, packId, kind, data, key }) => {
      // Two places, used in turn. The old one stays whole until the new one is ready.
      const before = await read<{ file: string }>(`packs/${subjectId}.json`);
      const file = before?.file === `${subjectId}.a` ? `${subjectId}.b` : `${subjectId}.a`;
      await files.write(`packs/${file}`, toBase64(data), 'bytes');
      await write(`packs/${subjectId}.json`, { subjectId, packId, kind, key: toBase64(key), file });
    },

    attempts: async (userId) => [...attempts.values()].filter((a) => a.userId === userId).map(({ answers: _, rev: __, ...summary }) => structured(summary) as AttemptSummary),
    attempt: async (id) => {
      const saved = attempts.get(id);
      const paper = saved && (await read<Attempt['paper']>(`papers/${id}.json`));
      return saved && paper ? { ...structured(saved), paper } : null;
    },
    addAttempt: async (attempt) => {
      await write(`papers/${attempt.id}.json`, attempt.paper);
      await save(attempt);
    },
    saveAttempt: save,
  };
}

/** A copy, so a change in the engine reaches us only when it is saved. */
const structured = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

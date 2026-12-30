const KEY = "acadmate:blog-visitor";
let inMemory: string | null = null; // used when localStorage is blocked

/** This browser's guest ID, if it has reacted before. */
export function readVisitorId(): string | null {
  try {
    return localStorage.getItem(KEY) ?? inMemory;
  } catch {
    return inMemory;
  }
}

/** Same, but makes one: only called when someone actually reacts. */
export function ensureVisitorId(): string {
  const existing = readVisitorId();
  if (existing) return existing;
  inMemory = crypto.randomUUID();
  try {
    localStorage.setItem(KEY, inMemory);
  } catch {
    // storage blocked: the ID lasts until the page is closed
  }
  return inMemory;
}

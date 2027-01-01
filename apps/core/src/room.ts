/**
 * One exam in a computer room, from opening sign-in to the last script.
 *
 *   prepared -> signin -> running <-> paused -> ended
 *
 * One admin starts it and everyone begins together. The main PC owns this state
 * and saves it after every change. Each function returns a new room, or throws
 * an EngineError with a message for the screen.
 *
 * `now` is milliseconds from a clock that never jumps. The main PC must not pass
 * the Windows clock straight in, or changing it mid-exam would change the time left.
 */
import { EngineError } from './types.ts';

const MINUTE = 60_000;
/** Longer than any real exam. Keeps a typing mistake, or Infinity, out of the end time. */
const MAX_MINUTES = 600;

export interface Seat {
  studentId: string;
  pcId: string;
  signedInAt: number;
  /** Arrived after the start. Waits until the admin lets them in. */
  waiting: boolean;
  extraMs: number;
  submittedAt: number | null;
  submittedBy: 'student' | 'admin' | 'time' | null;
  /** PCs the student was moved away from, and when. */
  left?: Record<string, number>;
  /** How many times an old PC has handed over answers since. */
  handovers?: number;
}

export interface Room {
  examId: string;
  durationMs: number;
  /** Students who may sit it. */
  expected: string[];
  phase: 'prepared' | 'signin' | 'running' | 'paused' | 'ended';
  startedAt: number | null;
  /** For everyone, before any one student's extra time. */
  endsAt: number | null;
  pausedAt: number | null;
  /** The last moment the main PC was known to be working. */
  aliveAt: number;
  seats: Record<string, Seat>;
}

export function newRoom(input: { examId: string; minutes: number; expected: string[] }, now: number): Room {
  if (!sensible(input.minutes)) throw new EngineError('bad-length', `The exam must last between 1 and ${MAX_MINUTES} minutes.`);
  return {
    examId: input.examId,
    durationMs: input.minutes * MINUTE,
    expected: [...new Set(input.expected)],
    phase: 'prepared',
    startedAt: null,
    endsAt: null,
    pausedAt: null,
    aliveAt: now,
    seats: {},
  };
}

export function openSignIn(room: Room, now: number): Room {
  need(room, ['prepared'], 'Sign-in is already open or the exam is over.');
  return { ...room, phase: 'signin', aliveAt: now };
}

/** Also used when a student's PC reconnects. */
export function signIn(room: Room, student: { studentId: string; pcId: string }, now: number): Room {
  // First, because the list may only be filled in when sign-in opens.
  if (room.phase === 'prepared') throw new EngineError('not-open', 'Sign-in is not open yet. Wait for your teacher.');
  if (!room.expected.includes(student.studentId)) throw new EngineError('not-listed', 'You are not on the list for this exam.');
  const seat = seatOf(room, student.studentId);
  if (seat?.submittedAt != null) throw new EngineError('submitted', 'You have already submitted this exam.');
  if (room.phase === 'ended') throw new EngineError('over', 'This exam is over.');
  if (seat) {
    if (seat.pcId === student.pcId) return room;
    throw new EngineError('other-pc', 'You are signed in on another computer. Ask your teacher to move you here.');
  }
  const taken = Object.values(room.seats).find((s) => s.pcId === student.pcId && s.submittedAt === null);
  if (taken) throw new EngineError('pc-in-use', 'Another student is using this computer for the exam.');
  return withSeat(room, {
    ...student,
    signedInAt: now,
    waiting: room.phase !== 'signin',
    extraMs: 0,
    submittedAt: null,
    submittedBy: null,
  });
}

export function start(room: Room, now: number): Room {
  need(room, ['signin'], 'Open sign-in before starting the exam.');
  if (!Object.keys(room.seats).length) throw new EngineError('nobody', 'No student has signed in yet.');
  return { ...room, phase: 'running', startedAt: now, endsAt: now + room.durationMs, aliveAt: now };
}

/** Latecomers finish with everyone else, unless given extra time. */
export function admit(room: Room, studentId: string): Room {
  need(room, ['running', 'paused'], 'The exam is not running.');
  return withSeat(room, { ...sitting(room, studentId), waiting: false });
}

/** Frees a student whose PC failed. Their answers and time carry on at the new PC. */
export function moveTo(room: Room, studentId: string, pcId: string, now: number): Room {
  const seat = sitting(room, studentId);
  const taken = Object.values(room.seats).some((s) => s.pcId === pcId && s.studentId !== studentId && s.submittedAt === null);
  if (taken) throw new EngineError('pc-in-use', 'Another student is using that computer.');
  const left = { ...seat.left, [seat.pcId]: now };
  delete left[pcId];
  return withSeat(room, { ...seat, pcId, left });
}

/** Tells the student's new PC that answers came from the old one. */
export function handOver(room: Room, studentId: string): Room {
  const seat = sitting(room, studentId);
  return withSeat(room, { ...seat, handovers: (seat.handovers ?? 0) + 1 });
}

export function addTime(room: Room, minutes: number, studentId?: string): Room {
  need(room, ['running', 'paused'], 'The exam is not running.');
  if (!sensible(minutes)) throw new EngineError('bad-length', `Add between 1 and ${MAX_MINUTES} minutes.`);
  if (studentId === undefined) return { ...room, endsAt: room.endsAt! + minutes * MINUTE };
  const seat = sitting(room, studentId);
  return withSeat(room, { ...seat, extraMs: seat.extraMs + minutes * MINUTE });
}

export function pause(room: Room, now: number): Room {
  need(room, ['running'], 'The exam is not running.');
  return { ...room, phase: 'paused', pausedAt: now, aliveAt: now };
}

/** Everyone gets the paused time back. */
export function resume(room: Room, now: number): Room {
  need(room, ['paused'], 'The exam is not paused.');
  return { ...room, phase: 'running', endsAt: room.endsAt! + (now - room.pausedAt!), pausedAt: null, aliveAt: now };
}

/**
 * When the main PC comes back after a power cut. The exam is paused from the last
 * moment it was working, so no student loses time, and waits for the admin.
 */
export function recover(room: Room, now: number): Room {
  return room.phase === 'running' ? { ...room, phase: 'paused', pausedAt: Math.min(room.aliveAt, now) } : room;
}

export function submit(room: Room, studentId: string, by: 'student' | 'admin', now: number): Room {
  need(room, by === 'admin' ? ['running', 'paused'] : ['running'], 'The exam is not running.');
  const seat = sitting(room, studentId);
  if (seat.waiting) throw new EngineError('waiting', 'Wait for your teacher to let you in.');
  return endIfDone(withSeat(room, { ...seat, submittedAt: now, submittedBy: by }));
}

/** Call about once a second. Hands in scripts whose time is up. */
export function tick(room: Room, now: number): Room {
  if (room.phase !== 'running') return room;
  const seats = { ...room.seats };
  for (const seat of Object.values(seats)) {
    const end = room.endsAt! + seat.extraMs;
    if (seat.submittedAt === null && now >= end && !seat.waiting) seats[seat.studentId] = { ...seat, submittedAt: end, submittedBy: 'time' };
  }
  const next = endIfDone({ ...room, seats, aliveAt: now });
  // Nobody is writing any more, and anyone still waiting was never let in.
  return next.phase === 'running' && now >= room.endsAt! && !writing(next).length ? { ...next, phase: 'ended' } : next;
}

export function endNow(room: Room, now: number): Room {
  need(room, ['running', 'paused'], 'The exam is not running.');
  const seats = { ...room.seats };
  for (const seat of writing(room)) seats[seat.studentId] = { ...seat, submittedAt: now, submittedBy: 'admin' };
  return { ...room, seats, phase: 'ended', pausedAt: null };
}

/** Null before the start and while waiting to be let in. */
export function timeLeft(room: Room, studentId: string, now: number): number | null {
  const seat = seatOf(room, studentId);
  if (!seat || seat.waiting || room.endsAt === null) return null;
  if (seat.submittedAt !== null || room.phase === 'ended') return 0;
  return Math.max(0, room.endsAt + seat.extraMs - (room.pausedAt ?? now));
}

/** The one gate for sending questions and saving answers. */
export function canWrite(room: Room, student: { studentId: string; pcId: string }, now: number): boolean {
  const seat = seatOf(room, student.studentId);
  return room.phase === 'running' && seat?.pcId === student.pcId && seat.submittedAt === null && (timeLeft(room, student.studentId, now) ?? 0) > 0;
}

export const missing = (room: Room): string[] => room.expected.filter((id) => !seatOf(room, id));

/**
 * The licence counts PCs connected right now, because some labs wipe PCs at every
 * restart. It counts network addresses, which the main PC sees for itself, because
 * a PC could send any id it likes. A student in the middle of an exam is never turned
 * away, even at another PC. Check their PIN before calling this.
 */
export function seatAllowed(who: { studentId: string; address: string }, connected: ReadonlySet<string>, computers: number, room: Room | null): boolean {
  if (connected.has(who.address) || connected.size < computers) return true;
  const busy = room?.phase === 'running' || room?.phase === 'paused';
  return busy && seatOf(room, who.studentId)?.submittedAt === null;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const sensible = (minutes: unknown): boolean => Number.isFinite(minutes) && (minutes as number) >= 1 && (minutes as number) <= MAX_MINUTES;
const seatOf = (room: Room, studentId: string): Seat | undefined =>
  Object.hasOwn(room.seats, studentId) ? room.seats[studentId] : undefined;
const writing = (room: Room) => Object.values(room.seats).filter((s) => s.submittedAt === null && !s.waiting);
const withSeat = (room: Room, seat: Seat): Room => ({ ...room, seats: { ...room.seats, [seat.studentId]: seat } });

/** Everyone listed has handed in. With someone still missing, the room stays open until time is up. */
function endIfDone(room: Room): Room {
  const done = !missing(room).length && Object.values(room.seats).every((s) => s.submittedAt !== null);
  return done ? { ...room, phase: 'ended', pausedAt: null } : room;
}

function sitting(room: Room, studentId: string): Seat {
  const seat = seatOf(room, studentId);
  if (!seat) throw new EngineError('not-signed-in', 'This student has not signed in.');
  if (seat.submittedAt !== null) throw new EngineError('submitted', 'This student has already submitted.');
  return seat;
}

function need(room: Room, phases: Room['phase'][], message: string): void {
  if (!phases.includes(room.phase)) throw new EngineError('wrong-phase', message);
}

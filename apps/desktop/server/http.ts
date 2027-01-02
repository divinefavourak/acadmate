import { createReadStream } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { screens } from './screens.ts';
import { EngineError } from '../../core/src/index.ts';
import type { Backups } from './backups.ts';
import type { Licensing } from './licensing.ts';
import { addresses } from './machine.ts';
import type { Pc, School, Session } from './school.ts';
import { cannotShowScreens, sendShortcut, setupPage } from './setup.ts';
import type { Updates } from './updates.ts';

const MAX_BODY = 1024 * 1024;
/** A whole school's list, or a long set of questions. Only for signed-in staff. */
const MAX_STAFF_BODY = 8 * MAX_BODY;

interface Call {
  school: School;
  licensing: Licensing | null;
  backups: Backups | null;
  updates: Updates | null;
  req: IncomingMessage;
  port: number;
  body: any;
  id: string;
  /** The second part of the path that varies. */
  item: string;
  who: Session;
  pc: Pc;
  token: string;
}
/** `admin-here` is an admin sitting at the main PC. */
type Who = 'anyone' | 'main-pc' | 'student' | 'staff' | 'admin' | 'admin-here';
type Route = [method: string, path: string, who: Who, run: (c: Call) => unknown];

/** `:id` is an exam, except where the path says otherwise. */
const ROUTES: Route[] = [
  ['GET', '/api/hello', 'anyone', ({ school }) => ({ app: 'acadmate', needsSetup: school.needsSetup() })],
  ['POST', '/api/setup', 'main-pc', ({ school, body }) => school.setUp(body)],
  ['POST', '/api/staff/sign-in', 'anyone', ({ school, body, pc }) => school.staffSignIn(body.username, body.password, pc)],
  ['POST', '/api/student/sign-in', 'anyone', ({ school, body, pc }) => school.studentSignIn(body.admissionNo, body.pin, pc)],

  ['GET', '/api/student/exams', 'student', ({ school, who }) => school.examsFor(who)],
  ['POST', '/api/student/exams/:id/join', 'student', ({ school, who, id }) => school.join(who, id)],
  ['GET', '/api/student/exams/:id/state', 'student', ({ school, who, id }) => school.stateFor(who, id)],
  ['GET', '/api/student/exams/:id/paper', 'student', ({ school, who, id }) => school.paperFor(who, id)],
  ['GET', '/api/student/exams/:id/pictures/:item', 'student', ({ school, who, id, item }) => school.pictureFor(who, id, item)],
  ['POST', '/api/student/exams/:id/answers', 'student', ({ school, who, id, body }) => school.saveAnswers(who, id, body)],
  ['POST', '/api/student/exams/:id/late', 'student', ({ school, who, id, body }) => school.sendLate(who, id, body)],
  ['POST', '/api/student/exams/:id/submit', 'student', ({ school, who, id }) => school.submit(who, id)],
  ['GET', '/api/student/exams/:id/result', 'student', ({ school, who, id }) => school.resultFor(who, id)],
  ['POST', '/api/student/sign-out', 'student', ({ school, token }) => school.signOut(token)],

  ['POST', '/api/staff/sign-out', 'staff', ({ school, token }) => school.signOut(token)],
  ['GET', '/api/subjects', 'staff', ({ school }) => school.subjects()],
  ['GET', '/api/classes', 'staff', ({ school }) => school.classes()],
  ['GET', '/api/classes/:id/students', 'staff', ({ school, id }) => school.studentsIn(id)],
  ['GET', '/api/exams', 'staff', ({ school }) => school.examList()],
  ['POST', '/api/exams', 'staff', ({ school, who, body }) => ({ id: school.createExam(who, body) })],
  ['GET', '/api/exams/:id/live', 'staff', ({ school, id }) => school.live(id)],
  ['GET', '/api/exams/:id/results', 'staff', ({ school, id }) => school.results(id)],
  ['GET', '/api/exams/:id/questions', 'staff', ({ school, id }) => school.questionReport(id)],
  ['GET', '/api/exams/:id/pictures/:item', 'staff', ({ school, id, item }) => ({ picture: school.examPicture(id, item) })],
  ['GET', '/api/reports/class/:id', 'staff', ({ school, id }) => school.classReport(id)],
  ['GET', '/api/reports/student/:id', 'staff', ({ school, id }) => school.studentReport(id)],

  // `:id` is a set, then a question.
  ['GET', '/api/sets', 'staff', ({ school, who }) => school.questionSets(who)],
  ['POST', '/api/sets', 'staff', ({ school, who, body }) => ({ id: school.addQuestionSet(who, body) })],
  ['GET', '/api/sets/:id', 'staff', ({ school, who, id }) => school.questionSet(who, id)],
  ['POST', '/api/sets/:id', 'staff', ({ school, who, id, body }) => school.renameQuestionSet(who, id, body)],
  ['POST', '/api/sets/:id/remove', 'staff', ({ school, who, id }) => school.removeQuestionSet(who, id)],
  ['POST', '/api/sets/:id/questions', 'staff', ({ school, who, id, body }) => school.addOwnQuestions(who, id, body.questions)],
  ['GET', '/api/questions/:id/picture', 'staff', ({ school, who, id }) => ({ picture: school.ownPicture(who, id) })],
  ['POST', '/api/questions/:id', 'staff', ({ school, who, id, body }) => school.changeOwnQuestion(who, id, body)],
  ['POST', '/api/questions/:id/remove', 'staff', ({ school, who, id }) => school.removeOwnQuestion(who, id)],

  // Teachers prepare exams. Only an admin runs them.
  ['GET', '/api/licence', 'staff', ({ licensing, port }) => ({ licence: licensing?.view() ?? null, addresses: addresses().map((a) => `http://${a}:${port}`) })],
  ['POST', '/api/licence/activate', 'admin', ({ licensing, body }) => licensing?.activate(body.key)],
  ['POST', '/api/licence/update', 'admin', ({ licensing }) => licensing?.startUpdate()],
  ['GET', '/api/backups', 'admin', ({ backups }) => backups?.view() ?? null],
  ['POST', '/api/backups/now', 'admin', ({ backups }) => backups?.now()],
  ['POST', '/api/backups/folder', 'admin-here', ({ backups, body }) => backups?.chooseFolder(body.folder)],
  ['GET', '/api/updates', 'admin', ({ updates }) => updates?.view() ?? null],
  ['POST', '/api/updates/check', 'admin', ({ updates }) => updates?.look()],
  ['POST', '/api/updates/download', 'admin', ({ updates }) => updates?.startDownload()],
  // Someone has to be there to say yes to Windows.
  ['POST', '/api/updates/install', 'admin-here', ({ updates }) => updates?.install()],
  ['POST', '/api/restore', 'main-pc', restore],
  ['GET', '/api/staff', 'admin', ({ school }) => school.staffList()],
  ['POST', '/api/staff', 'admin', ({ school, body }) => school.addStaff(body)],
  ['POST', '/api/classes', 'admin', ({ school, body }) => ({ id: school.addClass(body.name) })],
  ['POST', '/api/classes/:id/students', 'admin', ({ school, id, body }) => school.addStudents(id, body.students)],
  ['POST', '/api/students/import', 'admin', ({ school, body }) => school.importStudents(body.students, body.check === true)],
  ['POST', '/api/students/:id/pin', 'admin', async ({ school, id }) => ({ pin: await school.newPinFor(id) })],
  ['POST', '/api/exams/:id/open', 'admin', ({ school, updates, id }) => { updates?.mustNotBeInstalling(); school.openSignIn(id); }],
  ['POST', '/api/exams/:id/start', 'admin', ({ school, id }) => school.start(id)],
  ['POST', '/api/exams/:id/pause', 'admin', ({ school, id }) => school.pause(id)],
  ['POST', '/api/exams/:id/resume', 'admin', ({ school, id }) => school.resume(id)],
  ['POST', '/api/exams/:id/end', 'admin', ({ school, id }) => school.end(id)],
  ['POST', '/api/exams/:id/late', 'admin', ({ school, id, body }) => school.decideLate(id, body.studentId, body.add)],
  ['POST', '/api/exams/:id/release', 'admin', ({ school, id }) => school.release(id)],
  ['POST', '/api/exams/:id/admit', 'admin', ({ school, id, body }) => school.admit(id, body.studentId)],
  ['POST', '/api/exams/:id/move', 'admin', ({ school, id, body }) => school.move(id, body.studentId)],
  ['POST', '/api/exams/:id/add-time', 'admin', ({ school, id, body }) => school.addTime(id, body.minutes, body.studentId)],
  ['POST', '/api/exams/:id/submit-for', 'admin', ({ school, id, body }) => school.submitFor(id, body.studentId)],
];

/** On a new PC anyone at it may restore. Once there is an admin, only an admin may. */
async function restore({ school, backups, who, req }: Call) {
  try {
    if (!school.needsSetup() && who?.role !== 'admin') throw new EngineError('sign-in', 'Sign in as an admin first.');
    if (!backups) throw new EngineError('not-found', 'Backups are not available here.');
    return { notice: await backups.restore(req, String(req.headers['x-licence-key'] ?? '').slice(0, 60)) };
  } finally {
    // Takes the rest of a refused file, so the page gets the reason and not a broken connection.
    req.resume();
  }
}

const TABLE = ROUTES.map(([method, path, who, run]) => ({ method, who, run, match: new RegExp(`^${path.replace(/:\w+/g, '([\\w-]+)')}$`) }));
const STATUS: Record<string, number> = { 'sign-in': 401, wrong: 401, forbidden: 403, 'not-found': 404, 'no-exam': 404, 'slow-down': 429, 'too-big': 413 };

/** `ui` is the folder of built screens. */
export function serve(school: School, ui?: string, licensing: Licensing | null = null, backups: Backups | null = null, updates: Updates | null = null): Server {
  const files = ui ? screens(ui) : null;
  const ticking = setInterval(() => {
    try {
      school.tick();
    } catch (err) {
      // A full disk, for example. The next second tries again.
      console.error('tick failed', err);
    }
  }, 1000);

  const server = createServer(async (req, res) => {
    const page = req.url?.split('?')[0] ?? '/';
    const reading = req.method === 'GET' || req.method === 'HEAD';
    if (reading && page === '/setup') return setupPage(req, res, !!updates?.forStudents());
    if (reading && page === '/setup/old') return sendShortcut(req, res);
    if (page === '/setup/app') return sendInstaller(updates, req, res);
    // They would show a blank page.
    if (reading && page === '/' && cannotShowScreens(req)) return void res.writeHead(302, { location: '/setup', 'cache-control': 'no-store' }).end();
    if (files && !req.url?.startsWith('/api/')) return files(req, res);
    let status = 200;
    let out: unknown;
    try {
      out = (await handle(school, licensing, backups, updates, req)) ?? { ok: true };
    } catch (err) {
      if (err instanceof EngineError) {
        status = STATUS[err.code] ?? 409;
        out = { code: err.code, message: err.message };
      } else {
        console.error(req.method, req.url?.split('?')[0], err);
        status = 500;
        out = { code: 'failed', message: 'Something went wrong on the main computer. Try again.' };
      }
    }
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...(status === 413 ? { connection: 'close' } : {}),
    });
    res.end(JSON.stringify(out));
  });
  server.on('close', () => clearInterval(ticking));
  return server;
}

async function handle(school: School, licensing: Licensing | null, backups: Backups | null, updates: Updates | null, req: IncomingMessage): Promise<unknown> {
  const path = (req.url ?? '/').split('?')[0];
  for (const route of TABLE) {
    const found = route.method === req.method && path.match(route.match);
    if (!found) continue;
    const token = req.headers.authorization?.replace(/^Bearer /, '') ?? '';
    const who = token ? school.session(token) : null;
    if ((route.who === 'main-pc' || route.who === 'admin-here') && !isThisPc(req)) throw new EngineError('forbidden', 'Do this on the main computer.');
    if (route.who === 'student' || route.who === 'staff' || route.who === 'admin' || route.who === 'admin-here') {
      if (!who) throw new EngineError('sign-in', 'Sign in again.');
      const allowed = route.who.startsWith('admin') ? who.role === 'admin' : who.kind === route.who;
      if (!allowed) throw new EngineError('forbidden', 'You are not allowed to do that.');
    }
    const address = req.socket.remoteAddress ?? 'unknown';
    const pc = { address, pcId: String(req.headers['x-pc-id'] ?? '').slice(0, 64) || address };
    // A backup is a file, and is read as it comes in.
    const body = req.method === 'POST' && route.run !== restore ? await readBody(req, route.who === 'admin' || route.who === 'staff' ? MAX_STAFF_BODY : MAX_BODY) : {};
    // A restore signs everyone out, and may have finished while the body was coming in.
    if (who && !school.session(token)) throw new EngineError('sign-in', 'Sign in again.');
    return route.run({ school, licensing, backups, updates, req, port: req.socket.localPort ?? 0, body, id: found[1] ?? '', item: found[2] ?? '', who: who!, pc, token });
  }
  throw new EngineError('not-found', 'Not found.');
}

/** The installer, for student PCs. */
function sendInstaller(updates: Updates | null, req: IncomingMessage, res: ServerResponse): void {
  const found = updates?.forStudents();
  if (!found || (req.method !== 'GET' && req.method !== 'HEAD')) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' });
    return void res.end('The installer is not available now. An admin downloads it on the School page of the main computer. It is also closed while an exam is open.');
  }
  res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': found.size, 'content-disposition': `attachment; filename="${found.name}"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  if (req.method === 'HEAD') return void res.end();
  const file = createReadStream(found.file);
  file.on('error', () => res.destroy());
  res.on('close', () => file.destroy());
  file.pipe(res);
}

const isThisPc = (req: IncomingMessage) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');

async function readBody(req: IncomingMessage, most: number): Promise<any> {
  // Browsers only send this type across sites after asking, and we never say yes.
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new EngineError('bad-request', 'Send JSON.');
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > most) throw new EngineError('too-big', 'That is too much to send at once.');
    parts.push(part);
  }
  try {
    const body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // Falls through.
  }
  throw new EngineError('bad-request', 'Send JSON.');
}

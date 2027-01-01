import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sealPack } from '../../../acadmate-api/src/modules/packs/pack-file.ts';
import { serve } from '../server/http.ts';
import { School, type SchoolOptions } from '../server/school.ts';

export const MIN = 60_000;
export const PASSWORD = 'correct horse';

export function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'acadmate-'));
  return { file: join(dir, 'school.db'), remove: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Option B is always right. */
export function pack(code: string, count: number, examType: string | null = 'JAMB') {
  const id = code.toLowerCase();
  const { key, data } = sealPack({
    format: 1, subject: { id, code, name: code }, topics: [{ id: `${id}-t`, name: 'Topic' }], prose: [],
    images: { pic: { type: 'image/png', base64: 'AAAA' } },
    questions: Array.from({ length: count }, (_, i) => ({
      id: `${id}-${examType}-${i}`, text: `Question ${i}`, image: i === 0 ? 'pic' : null, year: 2024, school: null, examType,
      difficulty: 'MEDIUM', topicId: `${id}-t`, proseTextId: null, explanation: 'SECRET because',
      options: ['A', 'B', 'C', 'D'].map((label) => ({ id: `${id}-${examType}-${i}-${label}`, label, text: `Option ${label}${i}`, isCorrect: label === 'B' })),
    })),
  });
  return [1, new Uint8Array(data), new Uint8Array(key)] as const;
}

export async function running(options: SchoolOptions) {
  const school = await School.open(options);
  const server = serve(school);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: 'GET' | 'POST', path: string, o: { token?: string; pc?: string; body?: unknown } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.pc ? { 'x-pc-id': o.pc } : {}) },
      body: method === 'POST' ? JSON.stringify(o.body ?? {}) : undefined,
    });
    return { status: res.status, data: (await res.json()) as any };
  };
  const stop = async () => {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    school.close();
  };
  return { school, call, stop, base };
}

/** A school with an admin, a teacher, one class and some students. */
export async function newSchool(options: SchoolOptions, students = 3) {
  const app = await running(options);
  await app.school.addPack(...pack('MTH', 30));
  await app.school.addPack(...pack('PHY', 30));
  await app.call('POST', '/api/setup', { body: { username: 'head', name: 'Head', password: PASSWORD } });
  const admin = (await app.call('POST', '/api/staff/sign-in', { body: { username: 'Head', password: PASSWORD } })).data.token as string;
  await app.call('POST', '/api/staff', { token: admin, body: { username: 'teach', name: 'Teacher', password: PASSWORD, role: 'teacher' } });
  const teacher = (await app.call('POST', '/api/staff/sign-in', { body: { username: 'teach', password: PASSWORD } })).data.token as string;
  const classId = (await app.call('POST', '/api/classes', { token: admin, body: { name: 'SS3 A' } })).data.id as string;
  const list = Array.from({ length: students }, (_, i) => ({ admissionNo: `SS3/${i}`, name: `Student ${i}` }));
  const people = (await app.call('POST', `/api/classes/${classId}/students`, { token: admin, body: { students: list } })).data as { id: string; admissionNo: string; pin: string }[];
  const makeExam = async (more: object = {}) =>
    (await app.call('POST', '/api/exams', {
      token: teacher,
      body: { title: 'First term', classIds: [classId], minutes: 60, shuffle: true, showResults: 'when-released', plan: { kind: 'mixed', exam: 'JAMB', count: 20, parts: [{ subjectId: 'mth', weight: 1 }, { subjectId: 'phy', weight: 1 }] }, ...more },
    })).data.id as string;
  const signIn = async (i: number, pc = `pc-${i}`) =>
    (await app.call('POST', '/api/student/sign-in', { pc, body: { admissionNo: people[i].admissionNo, pin: people[i].pin } })).data.token as string;
  return { ...app, admin, teacher, classId, people, makeExam, signIn };
}

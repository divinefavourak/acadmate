// A full computer room: everyone signs in, starts, answers and submits at about the same time.
import { folder, newSchool } from './helpers.ts';

const STUDENTS = Number(process.argv[2] ?? 100);
const at = folder();
const s = await newSchool({ file: at.file, computers: () => STUDENTS }, STUDENTS);
const times: Record<string, number[]> = {};
let failed = 0;
const timed = async (name: string, work: () => Promise<{ status: number; data: any }>) => {
  const from = performance.now();
  const res = await work();
  (times[name] ??= []).push(performance.now() - from);
  if (res.status !== 200) { failed++; console.log(name, res.data); }
  return res.data;
};
const everyone = <T>(work: (i: number) => Promise<T>) => Promise.all(Array.from({ length: STUDENTS }, (_, i) => work(i)));

const exam = await s.makeExam({ shuffle: true });
const url = `/api/student/exams/${exam}`;
s.school.openSignIn(exam);
const tokens = await everyone((i) => timed('sign in', () => s.call('POST', '/api/student/sign-in', { pc: `pc-${i}`, body: { admissionNo: s.people[i].admissionNo, pin: s.people[i].pin } })).then((d) => d.token as string));
await everyone((i) => timed('join', () => s.call('POST', `${url}/join`, { token: tokens[i] })));
s.school.start(exam);
const papers = await everyone((i) => timed('get paper', () => s.call('GET', `${url}/paper`, { token: tokens[i] })));
// Far harder than real life: all 20 answers each, as fast as the PC can take them.
await everyone(async (i) => {
  for (const [n, q] of papers[i].questions.entries()) {
    const option = q.options.find((o: any) => /Option B/.test(o.text));
    await timed('save answer', () => s.call('POST', `${url}/answers`, { token: tokens[i], body: { rev: n + 1, answers: { [q.id]: option.id } } }));
    await timed('ask for news', () => s.call('GET', `${url}/state`, { token: tokens[i] }));
  }
});
await everyone((i) => timed('submit', () => s.call('POST', `${url}/submit`, { token: tokens[i] })));

for (const [name, list] of Object.entries(times)) {
  list.sort((a, b) => a - b);
  const pick = (p: number) => `${Math.round(list[Math.floor((list.length - 1) * p)])} ms`;
  console.log(name.padEnd(13), String(list.length).padStart(5), 'middle', pick(0.5).padStart(8), ' slowest', pick(1).padStart(8));
}
const results = s.school.results(exam);
console.log(`${results.length} results, ${results.filter((r) => r.detail.score === 100).length} with full marks, exam ${s.school.live(exam).phase}, ${failed} failed requests`);
await s.stop();
at.remove();
if (failed || results.length !== STUDENTS || results.some((r) => r.detail.score !== 100)) process.exit(1);

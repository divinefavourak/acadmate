/**
 * Uses the real app as a student would: links it, downloads subjects, loses the internet, studies, sits a mock,
 * is closed halfway and carries on. Run: node check/app.ts FOLDER WEBSITE_PID [--browser]
 * By default it drives the app on the connected phone or emulator. With --browser it drives Chrome on port 9333.
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const [folder, websitePid, browser] = process.argv.slice(2);
const APP = 'ng.com.acadmate.app';
/** An emulator still starting up may take a request and never answer it. Everything gives up in time, so it can be tried again. */
const adb = (...a: string[]) => execFileSync('adb', a, { encoding: 'utf8', timeout: 20_000 }).trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
class Silent extends Error {}
let ask: (method: string, params?: object, ms?: number) => Promise<any>;
let socket: WebSocket | null = null;

async function connect(): Promise<void> {
  const end = Date.now() + 90_000;
  for (;;) {
    try {
      if (!browser) adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${adb('shell', 'pidof', APP)}`);
      const pages = (await (await fetch('http://127.0.0.1:9333/json', { signal: AbortSignal.timeout(5000) })).json()) as { type: string; url: string; webSocketDebuggerUrl: string }[];
      const page = pages.find((p) => p.type === 'page' && p.url.startsWith('http'))!;
      socket?.close();
      const ws = (socket = new WebSocket(page.webSocketDebuggerUrl));
      await new Promise((done, no) => { ws.onopen = done; ws.onerror = no; setTimeout(() => no(new Error('the app did not take the connection')), 5000); });
      const waiting = new Map<number, (v: any) => void>();
      let n = 0;
      ws.onmessage = (m) => { const d = JSON.parse(String(m.data)); waiting.get(d.id)?.(d); waiting.delete(d.id); };
      ask = (method, params = {}, ms = 20_000) => new Promise((done, no) => {
        const id = ++n;
        const timer = setTimeout(() => no(new Silent(`no answer to ${method}`)), ms);
        waiting.set(id, (d) => { clearTimeout(timer); d.error ? no(new Error(d.error.message)) : done(d.result); });
        ws.send(JSON.stringify({ id, method, params }));
      });
      // A page that is replaced while the app starts takes the connection, then never answers.
      await ask('Runtime.evaluate', { expression: '1' }, 5000);
      return;
    } catch (err) {
      console.log(`not connected yet: ${(err as Error).message.split('\n')[0]}`);
      if (Date.now() > end) throw err;
      await wait(1000);
    }
  }
}
async function run<T = any>(expression: string, ms?: number): Promise<T> {
  const r = await ask('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, ms);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
/** Only looks, so it is safe to connect again and look once more. */
const text = () => run<string>('document.body?.innerText ?? ""', 5000).catch(async (err) => { if (err instanceof Silent) { console.log('the page stopped answering'); await connect(); } return ''; });
async function see(what: string, seconds = 30): Promise<void> {
  for (const end = Date.now() + seconds * 1000; Date.now() < end;) { if ((await text()).includes(what)) return; await wait(250); }
  throw new Error(`never saw "${what}". The screen said:\n${await text()}`);
}
async function tap(what: string): Promise<void> {
  const press = () => run<boolean>(`(() => { const box = [...document.querySelectorAll('dialog[open]')].pop() ?? document; const b = [...box.querySelectorAll('button,label')].find((x) => x.innerText.trim().startsWith(${JSON.stringify(what)}) && !x.disabled && x.offsetParent); b?.click(); return !!b; })()`);
  let ok = await press();
  // A button can wait for the page to load what it needs.
  for (let i = 0; i < 40 && !ok; i++) { await wait(250); ok = await press(); }
  if (!ok) throw new Error(`no button "${what}". The screen said:\n${await text()}`);
  await wait(300);
}
let shots = 0;
async function shot(name: string): Promise<void> {
  const file = `${folder}/${String(++shots).padStart(2, '0')}-${name}.png`;
  await wait(400);
  if (browser) writeFileSync(file, Buffer.from((await ask('Page.captureScreenshot')).data, 'base64'));
  else writeFileSync(file, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 50_000_000, timeout: 20_000 }));
}
async function reopen(): Promise<void> {
  if (browser) { await ask('Page.reload'); await wait(500); return; }
  adb('shell', 'am', 'force-stop', APP);
  adb('shell', 'am', 'start', '-n', `${APP}/.MainActivity`);
  await wait(1500);
  await connect();
}
const back = async () => { if (browser) await run(`document.querySelector('[data-back]').click()`); else adb('shell', 'input', 'keyevent', '4'); await wait(500); };
/** Nothing may be wider than the phone. */
async function fits(where: string): Promise<void> {
  const [page, screen] = await run<[number, number]>('[document.documentElement.scrollWidth, innerWidth]');
  if (page > screen + 1) throw new Error(`${where} is ${page - screen} pixels too wide`);
}
const picked = () => run<string | null>(`document.querySelector('.options input:checked')?.closest('label').innerText ?? null`);
const answer = `document.querySelector('.options input:not(:disabled)').click()`;

try {
  await connect();
  await see('Link your account');
  await shot('link');
  await tap('Show my code');
  await see('BKTR-7W4N');
  await see('On this phone');
  await fits('The code page');
  await shot('code');
  await fetch('http://127.0.0.1:4798/type-code');
  await see('Choose your subjects');
  await shot('subjects');
  await run(`document.querySelectorAll('.choices.one input').forEach((i) => i.click())`);
  await wait(300);
  await tap('Download');
  await see('JAMB mock', 60);
  for (let i = 0; i < 120 && (await text()).includes('Updating…'); i++) await wait(500);
  await fits('The home page');
  if ((await text()).includes('App version')) throw new Error('the phone offers computer updates');
  await shot('home');

  // No internet from here on.
  process.kill(Number(websitePid));
  await reopen();
  await see('JAMB mock');
  await tap('Start');
  await see('Choose one answer');
  await run(answer);
  await see('Why');
  await fits('Study');
  await shot('study');
  await back();
  await see('Carry on');
  await tap('Carry on');
  await see('Finish now');
  await tap('Finish now');
  await see('Time used');
  await fits('The answers');
  await shot('answers');
  await back();
  await see('How you are doing');

  await tap('JAMB mock');
  await see('Your three subjects');
  for (const i of [0, 1, 2]) { await run(`[...document.querySelectorAll('.split .stack .panel .choices:not(.one) input')][${i}].click()`); await wait(150); }
  await tap('Start the mock');
  await see('Question 1');
  await run(answer);
  await see('All answers saved');
  await fits('The mock');
  await shot('mock');
  const before = await picked();
  if (!before) throw new Error('the answer was not picked');
  await wait(1000);
  await reopen();
  await see('Carry on');
  await tap('Carry on');
  await see('Question 1');
  if ((await picked()) !== before) throw new Error(`the answer before closing was "${before}", and after it was "${await picked()}"`);
  // The last subject's tab starts out of sight on a phone.
  await run(`[...document.querySelectorAll('.exam aside .grid button')].pop().click()`);
  for (const _ of [1, 2, 3]) {
    await tap('Next');
    const seen = await run<boolean>(`(() => { const t = document.querySelector('.subjects [aria-current]').getBoundingClientRect(); return t.left >= 0 && t.right <= innerWidth + 1; })()`);
    if (!seen) throw new Error('the open subject is out of sight');
    await run(`[...document.querySelectorAll('.exam aside .grid button')].pop().click()`);
    await wait(200);
  }
  await tap('Submit');
  await see('Submit your exam?');
  if (!browser) { await back(); if ((await text()).includes('Submit your exam?')) throw new Error('the back button did not close the question'); await tap('Submit'); await see('Submit your exam?'); }
  await shot('submit');
  await tap('Submit exam');
  await see('Time used');
  await shot('result');
  await back();
  await see('Results');
  if (!browser) { await back(); await wait(1000); if (adb('shell', 'dumpsys', 'activity', 'activities').match(/ResumedActivity.*acadmate/)) throw new Error('the back button did not leave the app'); }
  console.log('The app links, downloads, works with no internet, and keeps a mock through a restart.');
  process.exit(0);
} catch (err) {
  await shot('failed').catch(() => {});
  console.error(err);
  process.exit(1);
}

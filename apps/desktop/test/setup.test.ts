import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'node:http';
import { shortcutFile } from '../server/setup.ts';
import { folder, running } from './helpers.ts';

const WIN7 = 'Mozilla/5.0 (Windows NT 6.1; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/109.0.0.0 Safari/537.36';
const IE = 'Mozilla/5.0 (Windows NT 6.1; Trident/7.0; rv:11.0) like Gecko';
const WIN10 = WIN7.replace('NT 6.1', 'NT 10.0').replace('109', '143');

test('old computers get a shortcut, and newer ones get both', async (t) => {
  const { file, remove } = folder();
  const app = await running({ file, computers: () => 5 });
  t.after(async () => { await app.stop(); remove(); });
  const ask = (path: string, agent: string, host?: string) =>
    new Promise<{ status: number; to?: string; name?: string; text: string }>((done, no) => {
      get(app.base + path, { headers: { 'user-agent': agent, ...(host ? { host } : {}) } }, (res) => {
        let text = '';
        res.setEncoding('utf8').on('data', (d) => (text += d)).on('end', () => done({ status: res.statusCode!, to: res.headers.location, name: res.headers['content-disposition'], text }));
      }).on('error', no);
    });
  const old = (await ask('/setup', WIN7)).text;
  assert.match(old, /href="\/setup\/old"/);
  assert.match(old, /Chrome is ready/);
  assert.doesNotMatch(old, /Windows 10/);
  assert.match((await ask('/setup', IE)).text, /Install Google Chrome/);
  assert.match((await ask('/setup', WIN7.replace('109', '49'))).text, /too old/);
  const newer = (await ask('/setup', WIN10)).text;
  assert.match(newer, /Windows 10 or 11/);
  assert.match(newer, /href="\/setup\/old"/);

  // Our screens would be blank in these.
  for (const agent of [IE, WIN7.replace('109', '49')]) assert.deepEqual([(await ask('/', agent)).status, (await ask('/', agent)).to], [302, '/setup']);
  for (const agent of [WIN7, WIN10]) assert.notEqual((await ask('/', agent)).status, 302);

  // What the browser says must not reach the script.
  const script = await ask('/setup/old', WIN7, "evil'&calc&");
  assert.match(script.name!, /Acadmate-Exam-Shortcut\.cmd/);
  assert.doesNotMatch(script.text, /evil|calc/);
});

test('the shortcut file is one Windows can read', () => {
  const file = shortcutFile('192.168.1.5', 4700, 'OFFICE-PC');
  assert.match(file, /'192\.168\.1\.5','OFFICE-PC'/);
  assert.doesNotMatch(shortcutFile('192.168.1.5', 4700, "a'b&c"), /a'b/);
  assert.doesNotMatch(file, /[^\r]\n/);
  for (const line of file.split('\r\n')) {
    assert.ok(line.length < 8000);
    // A % or a quote inside the PowerShell part would end it early.
    if (line.startsWith('powershell')) assert.doesNotMatch(/-Command "(.*?)"( \|\||$)/.exec(line)![1], /[%"]/);
  }
});

import type { IncomingMessage, ServerResponse } from 'node:http';
import { hostname } from 'node:os';
import { addresses } from './machine.ts';

/** The oldest Chrome the screens are built for. See `target` in apps/ui/vite.config.ts. */
const OLDEST_CHROME = 87;
/** The app needs Windows 10. These are Vista, 7, 8 and 8.1. */
const isOldWindows = (agent: string) => /Windows NT 6\./.test(agent);
const chromeVersion = (agent: string) => Number(/Chrome\/(\d+)/.exec(agent)?.[1] ?? 0);

/** Internet Explorer or a very old Chrome. Our screens would be blank in them. */
export function cannotShowScreens(req: IncomingMessage): boolean {
  const agent = req.headers['user-agent'] ?? '';
  const chrome = chromeVersion(agent);
  return /MSIE |Trident\//.test(agent) || (chrome > 0 && chrome < OLDEST_CHROME);
}

/** What a student PC gets at /setup. It has to open in Internet Explorer 8, so it is only plain HTML. */
export function setupPage(req: IncomingMessage, res: ServerResponse, installerReady: boolean): void {
  const agent = req.headers['user-agent'] ?? '';
  const chrome = chromeVersion(agent);
  const shortcut = `
<p>Students write in Google Chrome on this computer. The shortcut opens the exam full screen.</p>
<ol>
<li>${chrome >= OLDEST_CHROME ? 'Google Chrome is ready on this computer.' : `${chrome ? 'Chrome on this computer is too old. Update it' : 'Install Google Chrome'} first, if it is not here already. Version 109 is the last one for Windows 7 and 8. Without internet, bring its installer on a USB stick.`}</li>
<li><a class="button" href="/setup/old">Download the shortcut</a></li>
<li>Open the file. If Windows or Chrome asks, choose <b>Keep</b> or <b>Run</b>.</li>
<li>Open <b>Acadmate Exam</b> on the desktop.</li>
</ol>
<p>To close it, press Alt and F4. Students can do this too, so keep an eye on these computers during an exam.</p>`;
  const app = installerReady
    ? '<p>Download it, open the file, then choose <b>Student computer</b>.</p><p><a class="button" href="/setup/app">Download Acadmate</a></p>'
    : '<p>The installer is not available now. An admin downloads it on the School page of the main computer. It is also closed while an exam is open.</p>';
  const body = isOldWindows(agent)
    ? `<h1>Set up this old computer</h1>${shortcut}`
    : `<h1>Set up this computer</h1><h2>Windows 10 or 11</h2>${app}<h2>Windows 7 or 8, or if the app won’t install</h2>${shortcut}`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Set up Acadmate</title>
<style>body{max-width:620px;margin:40px auto;padding:0 20px;font:17px/1.6 Arial,sans-serif;color:#14233b;background:#fff}h1{font-size:28px}h2{font-size:20px;margin-top:36px}li{margin-bottom:12px}.button{display:inline-block;padding:10px 18px;background:#0b6fd6;color:#fff;text-decoration:none;border-radius:6px}</style>
</head><body>${body}</body></html>`;
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
  res.end(req.method === 'HEAD' ? undefined : html);
}

export function sendShortcut(req: IncomingMessage, res: ServerResponse): void {
  // From the connection, not from what the browser sent, as it goes into a script.
  const reached = (req.socket.localAddress ?? '').replace(/^::ffff:/, '');
  const address = /^(\d{1,3}\.){3}\d{1,3}$/.test(reached) && !reached.startsWith('127.') ? reached : addresses()[0] ?? '127.0.0.1';
  const data = shortcutFile(address, req.socket.localPort ?? 0, hostname());
  res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': Buffer.byteLength(data), 'content-disposition': 'attachment; filename="Acadmate-Exam-Shortcut.cmd"', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(req.method === 'HEAD' ? undefined : data);
}

/**
 * A Windows script with two jobs. Opened by hand, it keeps a copy of itself and puts a shortcut to it on the
 * desktop. Opened by that shortcut, it finds the main PC and opens Chrome. Windows 7 comes with PowerShell 2.
 */
export function shortcutFile(address: string, port: number, name: string): string {
  // The main PC's address can change when its router restarts. Its name does not.
  const hosts = [address, ...(/^[A-Za-z0-9-]{1,63}$/.test(name) ? [name] : [])].map((h) => `'${h}'`).join(',');
  const makeShortcut = [
    `$d=[Environment]::GetFolderPath('Desktop')`,
    `$s=(New-Object -ComObject WScript.Shell).CreateShortcut($d+'\\Acadmate Exam.lnk')`,
    `$s.TargetPath=$env:ACADMATE_RUN`, `$s.Arguments='open'`, `$s.WindowStyle=7`, `$s.IconLocation=$env:ACADMATE_CHROME+',0'`, `$s.Save()`,
  ].join('; ');
  const open = [
    `$u=''`,
    `do { $again=0; foreach ($h in @(${hosts})) { if (-not $u) { try { $w=New-Object Net.WebClient; $w.Proxy=$null; if ($w.DownloadString('http://'+$h+':${port}/api/hello') -match 'acadmate') { $u='http://'+$h+':${port}/' } } catch {} } }; `
      + `if (-not $u) { $again=(New-Object -ComObject WScript.Shell).Popup('The main Acadmate computer was not found. Check that it is on and that this computer is on the school network.',0,'Acadmate',53) } } while ($again -eq 4)`,
    // A Chrome of its own. One that is already open would ignore --kiosk.
    `if ($u) { $q=[string][char]34; Start-Process $env:ACADMATE_CHROME -ArgumentList ('--kiosk '+$u+' --user-data-dir='+$q+$env:ACADMATE_HOME+'\\Chrome'+$q+' --no-first-run --no-default-browser-check --no-proxy-server --disable-pinch --disable-features=Translate') }`,
  ].join('; ');
  return [
    '@echo off',
    'rem Opens the school exam in Chrome, for computers too old for the Acadmate app.',
    'setlocal',
    'title Acadmate',
    'set "ACADMATE_HOME=%LocalAppData%\\Acadmate Exam"',
    'set "ACADMATE_RUN=%ACADMATE_HOME%\\exam.cmd"',
    'set "ACADMATE_CHROME="',
    'for %%P in ("%ProgramFiles%" "%ProgramFiles(x86)%" "%ProgramW6432%" "%LocalAppData%") do if not defined ACADMATE_CHROME if exist "%%~P\\Google\\Chrome\\Application\\chrome.exe" set "ACADMATE_CHROME=%%~P\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined ACADMATE_CHROME goto nochrome',
    'if "%~1"=="open" goto open',
    'if not exist "%ACADMATE_HOME%" mkdir "%ACADMATE_HOME%"',
    'copy /y "%~f0" "%ACADMATE_RUN%" >nul || goto failed',
    `powershell -NoProfile -Command "${makeShortcut}" || goto failed`,
    'echo.',
    'echo   Done. Open "Acadmate Exam" on the desktop.',
    'echo.',
    'pause',
    'exit /b 0',
    ':open',
    `powershell -NoProfile -WindowStyle Hidden -Command "${open}"`,
    'exit /b 0',
    ':nochrome',
    'echo.',
    'echo   Google Chrome is not on this computer. Install it, then open this file again.',
    'echo   Version 109 is the last one for Windows 7 and 8.',
    'echo.',
    'pause',
    'exit /b 1',
    ':failed',
    'echo.',
    'echo   The shortcut could not be made. Ask whoever looks after this computer.',
    'echo.',
    'pause',
    'exit /b 1',
    '',
  ].join('\r\n');
}

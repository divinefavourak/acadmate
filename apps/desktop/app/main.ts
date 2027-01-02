/** The Windows app. One install does every job: a school's main PC, its student PCs, or a student's own PC. */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BrowserWindow, Menu, app, dialog, ipcMain, net, powerSaveBlocker, session, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { EngineError } from '../../core/src/index.ts';
import { search } from '../server/discovery.ts';
import { machineId } from '../server/machine.ts';
import { KEY_COOKIE, OWN_PORT, startOwn, type RunningOwn } from '../server/own.ts';
import { PORT, startSchool, type Running } from '../server/start.ts';
import { API, FOLDER, LICENCE_KEY, RELEASES, RELEASE_KEY, readConfig, saveConfig, tidyServer, type Config } from './config.ts';

const HERE = import.meta.dirname;
const START = join(HERE, 'start.html');
const START_URL = pathToFileURL(START).href;
const MAIN = `http://localhost:${PORT}`;
const OWN = `http://localhost:${OWN_PORT}`;
/** Where a student types the code. Fixed, so a page can't open anything else. */
const LINK_PAGE = 'https://acadmate.com.ng/link';

let window: BrowserWindow | null = null;
let running: Running | null = null;
let own: RunningOwn | null = null;
let locked = false;
let leaving = false;
/** Goes up with each choice on the start page, so a slow answer to an old one is ignored. */
let choice = 0;
let starting = false;
let refocus: NodeJS.Timeout | undefined;

// Each Windows account would otherwise start its own, and the second can't have the port.
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  void app.whenReady().then(open).catch(stopWith);
}

app.on('window-all-closed', () => app.quit());
app.on('before-quit', (event) => {
  const was = running ?? own;
  if (!was) return;
  // Let the database close first.
  event.preventDefault();
  running = own = null;
  void was.stop().finally(() => app.quit());
});

async function open(): Promise<void> {
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((_page, _what, answer) => answer(false));
  const config = readConfig();
  if (config.mode === 'main') await startMain();
  if (config.mode === 'own') await startMine();
  makeWindow();
  if (config.mode === 'main') await window!.loadURL(`${MAIN}/staff`);
  else if (config.mode === 'own') await window!.loadURL(`${OWN}/own`);
  else await showStart();
}

async function startMain(): Promise<void> {
  if (running) return;
  try {
    running = await startSchool({
      folder: FOLDER,
      ui: join(HERE, 'ui'),
      licence: { api: API, publicKey: LICENCE_KEY, machineId: machineId(), machineName: hostname(), appVersion: app.getVersion(), fetch: net.fetch as typeof fetch },
      updates: updatesFrom(),
    });
  } catch (err) {
    throw portTaken(err);
  }
  // A sleeping main PC would cut off the whole room.
  powerSaveBlocker.start('prevent-app-suspension');
}

/** Kept in this Windows account, so brothers and sisters sharing a PC each have their own. */
async function startMine(): Promise<void> {
  if (own) return;
  const key = randomBytes(32).toString('hex');
  try {
    await session.defaultSession.cookies.set({ url: OWN, name: KEY_COOKIE, value: key, httpOnly: true, sameSite: 'strict' });
    own = await startOwn({
      key,
      folder: join(app.getPath('userData'), 'practice'),
      ui: join(HERE, 'ui'),
      engine: { api: API, publicKey: LICENCE_KEY, deviceName: hostname(), appVersion: app.getVersion(), fetch: net.fetch as typeof fetch },
      updates: updatesFrom(),
    });
  } catch (err) {
    throw portTaken(err);
  }
}

const updatesFrom = () => (RELEASE_KEY ? { url: RELEASES, publicKey: RELEASE_KEY, version: app.getVersion(), folder: join(app.getPath('userData'), 'updates'), install, fetch: net.fetch as typeof fetch } : null);
const portTaken = (err: unknown) => ((err as NodeJS.ErrnoException).code === 'EADDRINUSE' ? new Error('Acadmate is already open in another Windows account on this computer. Close it there first.') : err);

/** Windows asks for permission first. Saying no leaves everything as it was. */
async function install(file: string): Promise<void> {
  if (process.platform !== 'win32') throw new EngineError('not-windows', 'Updates install on Windows only.');
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const start = "try { Start-Process -FilePath $env:ACADMATE_SETUP -ArgumentList '--updated','/S','--force-run' -Verb RunAs -ErrorAction Stop } catch { exit 1 }";
  const code = await new Promise<number | null>((done) => {
    const asking = spawn(powershell, ['-NoProfile', '-NonInteractive', '-Command', start], { env: { ...process.env, ACADMATE_SETUP: file }, windowsHide: true, stdio: 'ignore' });
    asking.once('error', () => done(null));
    asking.once('exit', done);
  });
  if (code !== 0) throw new EngineError('refused', 'Windows did not allow the update, so nothing has changed. Try again and choose Yes. You may need this computer’s administrator password.');
  leaving = true;
  // After the page has its answer.
  setTimeout(() => app.quit(), 300);
}

function makeWindow(): void {
  window = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 600, show: false, title: 'Acadmate', backgroundColor: '#f5f8fb',
    webPreferences: { preload: join(HERE, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, devTools: !app.isPackaged, spellcheck: false },
  });
  const page = window.webContents;
  window.once('ready-to-show', () => {
    window?.maximize();
    window?.show();
  });
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  page.on('will-navigate', (event, url) => {
    if (!isOurs(url)) event.preventDefault();
  });
  // A new page has no exam open yet, so it has to ask for the lock again. Not at the
  // start of a navigation, because one that is blocked above also gets that far.
  page.on('did-navigate', () => lock(false));
  page.on('did-fail-load', (_event, code, _text, url, isMainFrame) => {
    if (isMainFrame && code !== -3 && !url.startsWith('file:')) void showStart();
  });
  page.on('render-process-gone', () => page.reload());
  // After a moment, or two windows could fight over the focus forever.
  window.on('blur', () => {
    clearTimeout(refocus);
    if (locked) refocus = setTimeout(() => locked && !window?.isFocused() && window?.focus(), 300);
  });
  window.on('close', (event) => {
    if (locked) return event.preventDefault();
    if (leaving || !running?.school.examOn()) return;
    event.preventDefault();
    void dialog
      .showMessageBox(window!, {
        type: 'warning', buttons: ['Stay', 'Close Acadmate'], defaultId: 0, cancelId: 0, noLink: true,
        message: 'An exam is open.', detail: 'Closing Acadmate pauses it for every student until you open Acadmate again on this computer.',
      })
      .then(({ response }) => {
        if (response !== 1) return;
        leaving = true;
        window?.close();
      });
  });
}

const showStart = async () => window?.loadFile(START);

function isOurs(url: string): boolean {
  const { mode, server } = readConfig();
  try {
    return new URL(url).origin === (mode === 'main' ? MAIN : mode === 'own' ? OWN : server);
  } catch {
    return false;
  }
}

/** Keeps a student in the exam. Ctrl+Alt+Del still works, as Windows lets no app take it. */
function lock(on: boolean): void {
  if (locked === on || !window) return;
  locked = on;
  window.setKiosk(on);
  window.setAlwaysOnTop(on, 'screen-saver');
  if (on) window.focus();
}

// ─── What the pages may ask for ──────────────────────────────────────────────

const fromStart = (event: IpcMainInvokeEvent) => {
  if (event.senderFrame?.url.split(/[?#]/)[0] !== START_URL) throw new Error('not allowed');
};

/** This PC does that job, and its own page is asking. */
const fromPage = (event: IpcMainEvent | IpcMainInvokeEvent, mode: Config['mode']) =>
  readConfig().mode === mode && event.senderFrame === window?.webContents.mainFrame && isOurs(event.senderFrame?.url ?? '');

ipcMain.handle('config', (event) => {
  fromStart(event);
  return readConfig();
});
ipcMain.handle('search', (event) => {
  fromStart(event);
  return search();
});
async function become(mode: 'main' | 'own'): Promise<string> {
  if (starting) return 'Acadmate is still starting. Wait a moment.';
  const mine = ++choice;
  starting = true;
  try {
    await (mode === 'main' ? startMain() : startMine());
    if (mine !== choice) {
      // They chose something else meanwhile.
      const was = running ?? own;
      running = own = null;
      await was?.stop();
      return '';
    }
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  } finally {
    starting = false;
  }
  saveConfig({ mode, server: null });
  await window?.loadURL(mode === 'main' ? `${MAIN}/staff` : `${OWN}/own`);
  return '';
}
ipcMain.handle('be-main', (event) => {
  fromStart(event);
  return become('main');
});
ipcMain.handle('be-own', (event) => {
  fromStart(event);
  return become('own');
});
ipcMain.handle('be-student', async (event, typed: unknown) => {
  fromStart(event);
  const mine = ++choice;
  const server = tidyServer(typed);
  if (!server) return 'That address isn’t right. It looks like 192.168.1.5';
  try {
    const hello = (await (await net.fetch(`${server}/api/hello`, { signal: AbortSignal.timeout(4000) })).json()) as { app?: unknown };
    if (hello.app !== 'acadmate') throw new Error();
  } catch {
    return 'No Acadmate main computer answered there. Check that it is on and on the same network.';
  }
  if (mine !== choice) return '';
  saveConfig({ mode: 'student', server });
  await window?.loadURL(`${server}/`);
  return '';
});
ipcMain.handle('forget', (event) => {
  fromStart(event);
  choice++;
  saveConfig({ mode: null, server: null });
});
ipcMain.handle('pick-folder', async (event) => {
  if (!fromPage(event, 'main')) throw new Error('not allowed');
  const { filePaths } = await dialog.showOpenDialog(window!, { title: 'Choose where backups go', properties: ['openDirectory', 'createDirectory'] });
  return filePaths[0] ?? '';
});
ipcMain.on('lock', (event, on: unknown) => {
  if (fromPage(event, 'student')) lock(on === true);
});
ipcMain.on('open-link', (event) => {
  if (fromPage(event, 'own')) void shell.openExternal(LINK_PAGE);
});
/** Chosen by mistake on a school's computer. */
ipcMain.on('start-over', (event) => {
  if (!fromPage(event, 'own')) return;
  choice++;
  saveConfig({ mode: null, server: null });
  const was = own;
  own = null;
  void was?.stop().finally(showStart);
});

function stopWith(err: unknown): void {
  console.error(err);
  dialog.showErrorBox('Acadmate could not start', err instanceof Error ? err.message : String(err));
  app.exit(1);
}

if (!existsSync(START)) stopWith(new Error('Some of Acadmate is missing. Install it again.'));

import '@fontsource/outfit/latin-400.css';
import '@fontsource/outfit/latin-500.css';
import '@fontsource/outfit/latin-600.css';
import '@fontsource/outfit/latin-700.css';
import '../../ui/src/style.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { verifyAsync } from '@noble/ed25519';
import { setSignatureFallback } from '../../core/src/licence.ts';
import { Personal } from '../../core/src/personal.ts';
import { answerHere } from '../../ui/src/api';
import { Own } from '../../ui/src/own/Own';
import { phoneFiles } from './files';
import { phoneFetch } from './net';
import { fileStore } from './store';

declare const __API__: string;
declare const __LICENCE_KEY__: string;

const CHECK_MS = 60 * 60_000;
const LINK_PAGE = 'https://acadmate.com.ng/link';
const root = createRoot(document.getElementById('root')!);

/** Such as "SM-A155F", so the student knows which phone it is on the website. */
const phoneName = () => /Android [\d.]+; ([^;)]+?)(?: Build\/|;|\))/.exec(navigator.userAgent)?.[1] ?? 'My phone';

setSignatureFallback((signature, signed, publicKey) => verifyAsync(signature, signed, publicKey));

async function start() {
  const android = Capacitor.isNativePlatform();
  const engine = await Personal.open({
    api: __API__, publicKey: __LICENCE_KEY__, platform: 'android', deviceName: phoneName(),
    appVersion: android ? (await App.getInfo()).version : '0',
    store: await fileStore(phoneFiles), fetch: android ? phoneFetch : undefined, arrivesWhole: android,
  });
  // Updates come from the Play Store.
  answerHere((method, path, body) => (path.startsWith('/updates') ? Promise.resolve(null) : engine.handle(method, path, body)));
  window.acadmatePc = { lock: () => {}, openLink: () => { location.href = LINK_PAGE; } };
  root.render(<StrictMode><Own /></StrictMode>);

  const check = () => void engine.check().catch((err) => console.error('account check failed', err));
  setTimeout(check, 3000);
  setInterval(check, CHECK_MS);
  void App.addListener('resume', check);
  void App.addListener('backButton', back);
}

/** Android's back button: closes what is on top, then leaves the page, then the app. */
function back() {
  const dialog = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].pop();
  if (dialog) return void dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
  const leave = document.querySelector<HTMLButtonElement>('[data-back]');
  if (leave) return leave.click();
  void App.minimizeApp();
}

start().catch((err) => {
  console.error('the app could not open', err);
  root.render(<main className="centre"><h1>Acadmate could not open</h1><p>Check that this phone has space, then close the app and open it again. Your work is still here.</p></main>);
});

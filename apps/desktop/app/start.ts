import type { Found } from '../server/discovery.ts';
import type { Config } from './config.ts';

declare const acadmatePc: {
  config: () => Promise<Config>;
  search: () => Promise<Found[]>;
  beMain: () => Promise<string>;
  beStudent: (server: string) => Promise<string>;
  forget: () => Promise<void>;
};

const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const show = (id: 'choose' | 'find') => {
  get('choose').hidden = id !== 'choose';
  get('find').hidden = id !== 'find';
};
const problem = (text: string) => { get('problem').textContent = text; };

let looking = false;

async function look(last: string | null): Promise<void> {
  show('find');
  looking = true;
  while (looking) {
    // The one used before comes first, so a student PC opens by itself after a restart.
    if (last && !(await acadmatePc.beStudent(last))) return;
    const found = await acadmatePc.search();
    if (!looking) return;
    // The address can change overnight, so a lone main PC is used without asking.
    if (last && found.length === 1 && !(await acadmatePc.beStudent(`${found[0].address}:${found[0].port}`))) return;
    draw(found);
    await new Promise((next) => setTimeout(next, 2500));
  }
}

function draw(found: Found[]): void {
  get('finding').textContent = found.length ? 'Choose the main computer' : 'Looking for the main computer…';
  const list = get('list');
  const key = JSON.stringify(found);
  if (list.dataset.key === key) return;
  list.dataset.key = key;
  list.replaceChildren(...found.map((f) => {
    const button = document.createElement('button');
    const name = document.createElement('b');
    name.textContent = f.school || 'School not set up yet';
    const where = document.createElement('small');
    where.textContent = `${f.pc}, ${f.address}`;
    button.append(name, where);
    button.onclick = () => connect(`${f.address}:${f.port}`);
    return button;
  }));
}

async function connect(server: string): Promise<void> {
  problem('');
  problem(await acadmatePc.beStudent(server));
}

get('main').onclick = async () => {
  get<HTMLButtonElement>('main').disabled = true;
  problem(await acadmatePc.beMain());
  get<HTMLButtonElement>('main').disabled = false;
};
get('student').onclick = () => { problem(''); void look(null); };
get('back').onclick = async () => {
  looking = false;
  await acadmatePc.forget();
  problem('');
  show('choose');
};
get<HTMLFormElement>('type').onsubmit = (event) => {
  event.preventDefault();
  void connect(get<HTMLInputElement>('address').value);
};

void acadmatePc.config().then((config) => (config.mode === 'student' ? look(config.server) : show('choose')));

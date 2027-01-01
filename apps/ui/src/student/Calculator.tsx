import { useState } from 'react';
import { Dialog } from '../ui';
import { press, START } from './calc';

const KEYS = ['C', '√', '⌫', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', '.', '='];

export function Calculator({ onClose }: { onClose: () => void }) {
  const [s, set] = useState(START);
  return (
    <Dialog title="Calculator" onClose={onClose}>
      <output className="screen">{s.now}</output>
      <div className="calc">{KEYS.map((k) => <button key={k} className={k === '=' ? 'main' : ''} aria-label={k === '⌫' ? 'Delete' : k === 'C' ? 'Clear' : k === '√' ? 'Square root' : undefined} onClick={() => set((x) => press(x, k))}>{k}</button>)}</div>
      <div className="row"><button onClick={onClose}>Close</button></div>
    </Dialog>
  );
}

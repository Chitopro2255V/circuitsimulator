import { lazy, Suspense, useState } from 'react';
import App from './App';
import type { Incoming } from './AnalogApp';

const Analog = lazy(() => import('./AnalogApp'));
type Mode = 'digital' | 'analog';

/** Los dos modos quedan montados: cambiar de uno a otro no borra ningún circuito. */
export default function Root() {
  const [mode, setMode] = useState<Mode>(location.hash.startsWith('#a=') ? 'analog' : 'digital');
  const [opened, setOpened] = useState(mode === 'analog'), [incoming, setIncoming] = useState<Incoming>();
  const go = (m: Mode) => { if (m === 'analog') setOpened(true); setMode(m); };
  const brand = <>
    <svg className="logo" viewBox="0 0 32 32" aria-hidden><rect width="32" height="32" rx="8" /><path d="M4 12H10M4 20H10M23 16H28M10 8H15A8 8 0 0 1 15 24H10Z" /></svg>
    <h1>Laboratorio lógico</h1>
    <div className="modes" role="group" aria-label="Modo del tablero">
      <button aria-pressed={mode === 'digital'} onClick={() => go('digital')}>Digital</button>
      <button aria-pressed={mode === 'analog'} onClick={() => go('analog')}>Analógico</button>
    </div>
  </>;
  return <>
    <div className="mode" hidden={mode !== 'digital'}><App active={mode === 'digital'} brand={brand} onAnalog={i => { setIncoming(i); go('analog'); }} /></div>
    {opened && <div className="mode" hidden={mode !== 'analog'}><Suspense fallback={<header>{brand}</header>}><Analog active={mode === 'analog'} brand={brand} incoming={incoming} /></Suspense></div>}
  </>;
}

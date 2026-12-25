import { useEffect, useRef, useState } from 'react';
import { runs, type History } from './waves';

export interface Signal { id: string; name: string; clock?: boolean }
const UNIT = 26, HIGH = 6, LOW = 24, ROW = 30;
export const SPEEDS = [.5, 1, 2, 4, 8];

interface Props {
  history: History; signals: Signal[];
  shown: string[]; onShown: (ids: string[]) => void;
  running: boolean; onRun: () => void; onStep: () => void;
  hz: number; onHz: (hz: number) => void;
  onHot: (ids: string[]) => void; onClear: () => void; onClose: () => void;
  busy: boolean;
}

/** Ondas digitales: el ámbar marca los tramos en 1 y las guías, cada subida del reloj. */
export function Waves({ history, signals, shown, onShown, running, onRun, onStep, hz, onHz, onHot, onClear, onClose, busy }: Props) {
  const [picking, setPicking] = useState(false);
  const [at, setAt] = useState<number>(); // instante señalado, en casillas
  const box = useRef<HTMLDivElement>(null);
  const clock = signals.find(s => s.clock), rows = signals.filter(s => shown.includes(s.id));
  const total = history.length, width = total * UNIT, when = at !== undefined && at < total ? at : undefined;
  const rises = clock ? runs(history, clock.id).filter(r => r.on && r.from).map(r => r.from * UNIT) : [];
  useEffect(() => { if (box.current) box.current.scrollLeft = box.current.scrollWidth; }, [history]);

  const point = (e: React.PointerEvent) => {
    const track = (e.target as Element).closest('svg')?.getBoundingClientRect();
    setAt(track && (e.clientX - track.left) / UNIT);
  };

  return (
    <section className="waves" aria-label="Diagrama de tiempo">
      <div className="bar">
        <h2>Diagrama de tiempo</h2>
        {clock && <>
          <button disabled={busy} onClick={onRun}>{running ? 'Pausar' : 'Correr'}</button>
          <button disabled={busy || running} onClick={onStep}>Un flanco</button>
          <label><span>Reloj a </span><select aria-label="Frecuencia del reloj" value={hz} onChange={e => onHz(Number(e.target.value))}>{SPEEDS.map(s => <option key={s} value={s}>{String(s).replace('.', ',')} Hz</option>)}</select></label>
        </>}
        <button aria-expanded={picking} onClick={() => setPicking(!picking)}>Señales</button>
        <button onClick={onClear}>Limpiar</button>
        <button className="ctl" aria-label="Cerrar diagrama de tiempo" onClick={onClose}>×</button>
      </div>
      {picking && <div className="ideas" role="group" aria-label="Señales visibles">
        {signals.map(s => <button key={s.id} aria-pressed={shown.includes(s.id)}
          onClick={() => onShown(shown.includes(s.id) ? shown.filter(x => x !== s.id) : [...shown, s.id])}>{s.name}</button>)}
      </div>}
      {rows.length ? <div className="tracks" ref={box} tabIndex={0} aria-label="Ondas" onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(undefined)}>
        {rows.map(s => {
          const parts = runs(history, s.id), end = parts.at(-1);
          const on = (when === undefined ? end : parts.find(p => when < p.to))?.on;
          const high = parts.filter(p => p.on).map(p => `M${p.from * UNIT} ${p.from ? `${LOW}V` : ''}${HIGH}H${p.to * UNIT}${p === end ? '' : `V${LOW}`}`).join('');
          const low = parts.filter(p => !p.on).map(p => `M${p.from * UNIT} ${LOW}H${p.to * UNIT}`).join('');
          return (
            <div key={s.id} className={s.clock ? 'track top' : 'track'} onMouseEnter={() => onHot([s.id.split(':')[0]])} onMouseLeave={() => onHot([])}>
              <span className="who">{s.name}<i className={on ? 'bit one' : 'bit'}>{Number(!!on)}</i></span>
              <svg width={width} height={ROW} role="img" aria-label={`${s.name}: ${history.slice(-16).map(slot => Number(!!slot.at(-1)![s.id])).join(' ')}`}>
                <path className="rise" d={rises.map(x => `M${x} 0V${ROW}`).join('')} />
                <path className="low" d={low} /><path className="high" d={high} />
                {when !== undefined && <path className="cursor" d={`M${when * UNIT} 0V${ROW}`} />}
              </svg>
            </div>
          );
        })}
      </div> : <p className="note">{signals.length ? 'Elige al menos una señal para ver su onda.' : 'Agrega un interruptor o un reloj y un LED: aquí verás cómo cambian con el tiempo.'}</p>}
      {total < 2 && !!rows.length && <p className="note">{clock ? 'Pulsa «Un flanco» para mover el reloj un paso, o «Correr» para que lata solo. Las líneas verticales marcan cada subida.' : 'Mueve un interruptor: cada cambio avanza el diagrama un paso.'}</p>}
    </section>
  );
}

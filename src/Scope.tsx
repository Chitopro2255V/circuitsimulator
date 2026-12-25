import { useEffect, useRef, useState } from 'react';
import { showValue } from './analog';
import { WINDOW, type Sample } from './useAnalog';

export interface Trace { key: string; id: string; of: 'v' | 'i'; name: string }
export const PACES: [number, string][] = [[10, '10 veces más rápido'], [1, 'Tiempo real'], [.1, '10 veces más lento'], [.01, '100 veces más lento'], [.001, '1000 veces más lento']];
const ROW = 62, PAD = 9, NAME = 112, SCALE = 58; // columnas del nombre, a la izquierda, y de la escala, a la derecha

/** Un tope redondo para la escala: 1, 2 o 5 por una potencia de diez. */
const round = (n: number) => { const p = 10 ** Math.floor(Math.log10(n)); return [1, 2, 5, 10].map(k => k * p).find(k => k >= n * .999)!; };

interface Props {
  history: Sample[]; traces: Trace[]; shown: string[]; onShown: (keys: string[]) => void;
  running: boolean; resting: boolean; onRun: () => void; onReset: () => void;
  speed: number; onSpeed: (n: number) => void; onHot: (id?: string) => void; onClose: () => void;
}

/** Voltaje y corriente en el tiempo. Cada señal tiene su propia fila y escala, y todas comparten el eje del tiempo. */
export function Scope({ history, traces, shown, onShown, running, resting, onRun, onReset, speed, onSpeed, onHot, onClose }: Props) {
  const [picking, setPicking] = useState(false), [at, setAt] = useState<number>(), [width, setWidth] = useState(600);
  const plot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setWidth(Math.max(120, e.contentRect.width - NAME - SCALE)));
    watch.observe(plot.current!);
    return () => watch.disconnect();
  }, []);
  const rows = traces.filter(t => shown.includes(t.key)), span = WINDOW * speed, end = Math.max(span, history.at(-1)?.t ?? 0), begin = end - span;
  const x = (t: number) => (t - begin) / span * width, seen = history.filter(s => s.t >= begin);
  const when = at === undefined ? undefined : seen.reduce<Sample | undefined>((a, s) => (!a || Math.abs(x(s.t) - at) < Math.abs(x(a.t) - at) ? s : a), undefined);
  const point = (e: React.PointerEvent) => { const left = e.clientX - plot.current!.getBoundingClientRect().left - NAME; setAt(left >= 0 && left <= width ? left : undefined); };
  const step = round(span / 5), ticks = Array.from({ length: 12 }, (_, i) => (Math.ceil(begin / step) + i) * step).filter(t => t <= end + step / 1e3);

  return (
    <section className="waves scope" aria-label="Gráfica en el tiempo">
      <div className="bar">
        <h2>Gráfica <span className="note">{!running ? 'En pausa' : resting ? 'Estable: ya nada cambia' : 'Midiendo'}</span></h2>
        <button onClick={onRun}>{running ? 'Pausar' : 'Seguir'}</button>
        <button onClick={onReset}>Reiniciar</button>
        <select aria-label="Velocidad del tiempo" value={speed} onChange={e => onSpeed(Number(e.target.value))}>{PACES.map(([n, text]) => <option key={n} value={n}>{text}</option>)}</select>
        <button aria-expanded={picking} onClick={() => setPicking(!picking)}>Señales</button>
        <button className="ctl" aria-label="Cerrar gráfica" onClick={onClose}>×</button>
      </div>
      {picking && <div className="ideas" role="group" aria-label="Señales visibles">
        {traces.map(t => <button key={t.key} aria-pressed={shown.includes(t.key)} onClick={() => onShown(shown.includes(t.key) ? shown.filter(k => k !== t.key) : [...shown, t.key])}>{t.name}</button>)}
      </div>}
      <div className="tracks" ref={plot} tabIndex={0} aria-label="Señales en el tiempo" onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(undefined)}>
        {rows.map(r => {
          const unit = r.of === 'v' ? 'V' : 'A', points = seen.filter(s => s[r.of][r.id] !== undefined).map(s => [s.t, s[r.of][r.id]] as const);
          const values = points.map(p => p[1]), floor = r.of === 'v' ? 1 : 1e-4;
          const high = round(Math.max(floor, ...values)), under = Math.min(0, ...values), low = under < -high / 50 ? -round(-under) : 0;
          const y = (v: number) => PAD + (high - v) / (high - low) * (ROW - 2 * PAD), now = (when ?? seen.at(-1))?.[r.of][r.id];
          return (
            <div key={r.key} className="track" onMouseEnter={() => onHot(r.id)} onMouseLeave={() => onHot()}>
              <span className="who"><span>{r.name}</span><strong>{now === undefined ? '–' : showValue(now, unit)}</strong></span>
              <svg width={width + SCALE} height={ROW} role="img" aria-label={`${r.name}: ${now === undefined ? 'sin datos' : showValue(now, unit)}`}>
                <path className="grid" d={`M0 ${y(high)}H${width}M0 ${y(0)}H${width}`} /><path className="grid tick" d={ticks.map(t => `M${x(t)} 0V${ROW}`).join('')} />
                <path className="high" d={points.map(([t, v], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)} ${y(v).toFixed(1)}`).join('')} />
                {resting && !!points.length && <path className="rest" d={`M${x(points.at(-1)![0])} ${y(points.at(-1)![1])}H${width}`} />}
                <text className="scale" x={width + 7} y={y(high) + 4}>{showValue(high, unit)}</text><text className="scale" x={width + 7} y={y(0) + 4}>0</text>
                {when && <path className="cursor" d={`M${x(when.t)} 0V${ROW}`} />}
                {when && now !== undefined && <circle className="spot" cx={x(when.t)} cy={y(now)} r="4" />}
              </svg>
            </div>
          );
        })}
        {!!rows.length && <div className="track axis"><span className="who">{when ? `t = ${showValue(when.t, 's')}` : 'Tiempo'}</span><svg width={width + SCALE} height="22" aria-hidden>
          {ticks.map((t, i) => x(t) < width - 26 && <text key={i} className="scale" x={x(t) + 4} y="15">{showValue(t, 's')}</text>)}</svg></div>}
      </div>
      {!rows.length && <p className="note">Agrega un voltímetro o un amperímetro, o elige una medida en «Señales».</p>}
    </section>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { across, advance, compile, REST, solve, type Link, type Part, type Solution } from './analog';

/** Una medida: el tiempo, y el voltaje y la corriente de cada pieza. */
export interface Sample { t: number; v: Record<string, number>; i: Record<string, number> }
export const WINDOW = 10; // segundos de reloj que caben en la gráfica
const FRAME = 40, STEPS = 16, CALM = 13; // milisegundos por cuadro, pasos por cuadro y cuadros quietos para descansar

const measure = (parts: Part[], s: Solution): Sample => ({ t: s.state.t, v: Object.fromEntries(parts.map(p => [p.id, across(s, p)])), i: s.amps });
const still = (a: Sample, b: Sample) => Object.keys(b.v).every(id => Math.abs(b.v[id] - (a.v[id] ?? 0)) < 2e-4);

/** Hace avanzar el circuito con el reloj real (por `speed`) y descansa cuando ya nada cambia. */
export function useAnalog(parts: Part[], links: Link[], { active, running, speed }: { active: boolean; running: boolean; speed: number }) {
  const key = JSON.stringify([parts, links]); // mover una pieza no cambia el circuito
  const net = useMemo(() => compile(parts, links), [key]);
  const state = useRef(REST);
  const [solution, setSolution] = useState<Solution>();
  const [history, setHistory] = useState<Sample[]>([]);
  const [resting, setResting] = useState(false);
  const [epoch, setEpoch] = useState(0);

  useEffect(() => {
    if (!active) return;
    const now = solve(net, state.current, 1e-9), t = state.current.t; // el efecto inmediato de un cambio, sin que pase el tiempo
    if (now.ok) state.current = { ...now.state, t };
    setSolution(now);
    const recent: Sample[] = [{ ...measure(net.parts, now), t }];
    setHistory(h => [...h, recent[0]]);
    setResting(false);
    if (!running || !now.ok || !net.parts.length) return;
    let last = performance.now(), frame = requestAnimationFrame(function loop(time) {
      if (time - last >= FRAME) {
        const s = advance(net, state.current, Math.min(time - last, 100) / 1000 * speed, STEPS);
        last = time;
        if (!s.ok) return setSolution(s);
        state.current = s.state;
        const sample = measure(net.parts, s);
        recent.push(sample);
        setSolution(s);
        setHistory(h => [...h.filter(x => x.t > sample.t - WINDOW * speed * 1.05), sample]);
        if (recent.length > CALM && still(recent.shift()!, sample)) return setResting(true);
      }
      frame = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(frame);
  }, [net, active, running, speed, epoch]);

  /** Vuelve al segundo cero, con los capacitores descargados. */
  const reset = () => { state.current = REST; setHistory([]); setEpoch(e => e + 1); };
  return { net, solution, history, resting, reset };
}

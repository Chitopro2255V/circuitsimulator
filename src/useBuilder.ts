import { useEffect, useMemo, useRef, useState } from 'react';
import type { Edge, ReactFlowInstance } from '@xyflow/react';
import { framesOf, layout, refsOf, runTests, sizeOf, toGates, wiresOf, type BuildEvent, type Point, type Step, type Test } from './build';
import { isInput, powerOn, type Values } from './engine';
import type { CircuitNode } from './nodes';
import { OFFLINE, readEvents } from './stream';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Tiempo para leer la explicación antes de colocar la siguiente pieza. */
const pause = (s?: Step) => (s ? 900 + s.why.length * 32 : 300);

interface Session {
  phase: 'idle' | 'build' | 'test' | 'done';
  title: string; summary: string; steps: Step[]; tests: Test[];
  complete: boolean; // el servidor ya envió todo
  placed: number;    // piezas colocadas en el tablero
  playing: boolean;
  test: number;
  spot: number;      // pieza consultada cuando el circuito ya está terminado
  error: string;
  source: 'ia' | 'verilog';
}
const EMPTY: Session = { phase: 'idle', title: '', summary: '', steps: [], tests: [], complete: false, placed: 0, playing: true, test: 0, spot: -1, error: '', source: 'ia' };

interface Board {
  nodes: CircuitNode[]; edges: Edge[]; flow?: ReactFlowInstance<CircuitNode, Edge>; memory: React.RefObject<Values>;
  setNodes: React.Dispatch<React.SetStateAction<CircuitNode[]>>; setEdges: React.Dispatch<React.SetStateAction<Edge[]>>;
}

export function useBuilder({ nodes, edges, flow, memory, setNodes, setEdges }: Board) {
  const [s, setSession] = useState(EMPTY);
  const patch = (p: Partial<Session> | ((s: Session) => Partial<Session>)) => setSession(old => ({ ...old, ...(typeof p === 'function' ? p(old) : p) }));
  const [speed, setSpeed] = useState(1);
  const request = useRef<AbortController>(null);
  const undo = useRef<() => void>(null);
  const at = useRef<Record<string, Point>>({}); // posiciones dibujadas en este instante
  const plan = useMemo(() => layout(s.steps), [s.steps]);
  const results = useMemo(() => runTests(s.steps, s.tests), [s.steps, s.tests]);
  const { phase, steps, placed, playing, complete } = s;
  const busy = phase === 'build' || phase === 'test';

  const close = () => { request.current?.abort(); undo.current = null; setSession(EMPTY); };
  const restore = (error = '') => {
    request.current?.abort();
    memory.current = {};
    undo.current?.();
    undo.current = null;
    setSession({ ...EMPTY, error });
  };

  /** Vacía el tablero para construir. `back` lo devuelve a como estaba. */
  const begin = (back: () => void, session: Partial<Session> = {}) => {
    request.current?.abort();
    undo.current ??= back; // al pedir otro diseño, "volver" sigue llevando al circuito del usuario
    memory.current = {};
    at.current = {};
    setNodes([]);
    setEdges([]);
    setSession({ ...EMPTY, phase: 'build', ...session });
  };
  /** Dibuja un circuito que ya está completo, con la misma animación. */
  const draw = (circuit: Pick<Session, 'title' | 'summary' | 'steps'>, back: () => void) => begin(back, { ...circuit, complete: true, source: 'verilog' });
  const build = async (prompt: string, back: () => void) => {
    begin(back);
    const control = request.current = new AbortController();
    try {
      await readEvents<BuildEvent>('/api/build', { prompt }, control.signal, e => {
        if (e.type === 'plan') patch({ title: e.title, summary: e.summary });
        else if (e.type === 'step') patch(old => ({ steps: [...old.steps, e.step] }));
        else if (e.type === 'done') patch({ tests: e.tests, complete: true });
        else restore(e.error);
      });
    } catch {
      if (!control.signal.aborted) restore(OFFLINE);
    }
  };

  // Dibuja las piezas colocadas. Si al llegar más piezas cambia la distribución, las anteriores se deslizan a su lugar.
  useEffect(() => {
    if (phase === 'idle') return;
    const shown = steps.slice(0, placed), now = phase === 'build' ? shown.at(-1) : undefined;
    const from = at.current, began = performance.now();
    let frame = 0;
    const paint = (time: number) => {
      const t = calm ? 1 : Math.min(1, Math.max(0, time - began) / 420), ease = 1 - (1 - t) ** 3;
      const p = Object.fromEntries(Object.entries(plan.at).map(([id, to]) => {
        const f = from[id] ?? to;
        return [id, { x: f.x + (to.x - f.x) * ease, y: f.y + (to.y - f.y) * ease }];
      }));
      at.current = p;
      setNodes(old => shown.map(step => {
        const was = old.find(n => n.id === step.id) ?? { id: step.id, type: step.kind, data: { name: step.id, ...(step.chip && { chip: step.chip }) } };
        const className = !now ? '' : step === now ? 'landing' : refsOf(now).some(r => r.source === step.id) ? '' : 'dim';
        return { ...was, position: p[step.id], className };
      }));
      setEdges(wiresOf(shown).map(w => {
        const id = `${w.source}-${w.target}-${w.targetHandle}`;
        const forward = plan.at[w.source].x < plan.at[w.target].x;
        return {
          ...w, id, className: !now ? '' : w.target === now.id || w.source === now.id ? 'fresh' : 'dim',
          type: 'trace', data: forward ? { via: plan.lanes[id].map(l => ({ ...p[l], w: plan.at[l].w })) } : { back: true },
        };
      }));
      if (t < 1) frame = requestAnimationFrame(paint);
    };
    paint(began);
    return () => cancelAnimationFrame(frame);
  }, [plan, placed, phase]);

  // Encuadra el circuito; si no cabe con buen tamaño (en un teléfono), la cámara sigue a la pieza actual.
  const focus = phase === 'build' ? steps[placed - 1]?.id : phase === 'done' ? steps[s.spot]?.id : undefined;
  useEffect(() => {
    if (!flow || phase === 'idle' || !steps.length) return;
    const view = requestAnimationFrame(() => {
      const box = document.querySelector('.react-flow')!.getBoundingClientRect();
      const spots = steps.map(x => ({ x: plan.at[x.id].x, y: plan.at[x.id].y, ...sizeOf(x) }));
      const left = Math.min(...spots.map(p => p.x)), top = Math.min(...spots.map(p => p.y));
      const w = Math.max(...spots.map(p => p.x + p.w)) - left, h = Math.max(...spots.map(p => p.y + p.h)) - top;
      const pad = 34, bar = 34; // `bar`: franja inferior para los botones de zoom
      const zoom = Math.min(1.25, (box.width - pad * 2) / w, (box.height - pad * 2 - bar) / h);
      const close = focus && zoom < .5 ? spots[steps.findIndex(x => x.id === focus)] : undefined;
      flow.setCenter(close ? close.x + close.w / 2 : left + w / 2, close ? close.y + close.h / 2 : top + h / 2 + bar / 2 / zoom, { zoom: close ? .72 : zoom, duration: calm ? 0 : 500 });
    });
    return () => cancelAnimationFrame(view);
  }, [flow, plan, phase, focus]);

  // Reproduce los pasos y, al terminar, pasa a la autoprueba.
  // Depende de `ready` y no de cuántos pasos hay: si no, cada paso que llega reiniciaría la espera.
  const ready = placed < steps.length, finished = complete && !ready;
  useEffect(() => {
    if (phase !== 'build' || !playing || !(ready || finished)) return;
    const timer = setTimeout(() => patch(ready ? { placed: placed + 1 } : { phase: s.tests.length ? 'test' : 'done', test: 0 }), pause(steps[placed - 1]) / speed);
    return () => clearTimeout(timer);
  }, [phase, playing, placed, ready, finished, speed]);

  // Autoprueba: mueve las entradas del tablero caso por caso. Con reloj, cada caso son dos momentos.
  useEffect(() => {
    if (phase !== 'test') return;
    if (!s.test) memory.current = powerOn(toGates(steps), wiresOf(steps));
    const inputs = steps.filter(isInput).map(x => x.id), frames = framesOf(steps, s.tests[s.test].in);
    const show = (bits: string) => setNodes(old => old.map(n => (inputs.includes(n.id) ? { ...n, data: { ...n.data, on: bits[inputs.indexOf(n.id)] === '1' } } : n)));
    show(frames[0]);
    const rise = frames[1] ? setTimeout(() => show(frames[1]), 450 / speed) : undefined;
    const timer = setTimeout(() => patch(s.test + 1 < s.tests.length ? { test: s.test + 1 } : { phase: 'done' }), 900 / speed);
    return () => { clearTimeout(rise); clearTimeout(timer); };
  }, [phase, s.test, speed]);

  useEffect(() => () => request.current?.abort(), []);

  // Repetir vuelve a dibujar todo: solo se ofrece si el usuario no ha modificado el circuito.
  const same = nodes.length === steps.length && steps.every(x => nodes.some(n => n.id === x.id))
    && edges.map(e => e.id).sort().join() === wiresOf(steps).map(w => `${w.source}-${w.target}-${w.targetHandle}`).sort().join();

  return {
    ...s, plan, results, busy, speed, focus, same,
    waiting: phase === 'build' && !complete && placed >= steps.length,
    build, draw, close, restore: () => restore(), canRestore: phase === 'done' && !!undo.current,
    setSpeed,
    toggle: () => patch({ playing: !playing }),
    /** Durante la construcción viaja a ese paso; después, solo muestra su explicación. */
    go: (n: number) => patch(phase === 'build' ? { placed: Math.max(1, Math.min(n, steps.length)), playing: false } : { spot: n - 1 === s.spot ? -1 : n - 1 }),
    skip: () => patch(phase === 'test' ? { phase: 'done' } : { placed: steps.length, playing: true }),
    replay: () => { memory.current = {}; patch({ phase: 'build', placed: 0, playing: true, spot: -1 }); },
  };
}
export type Builder = ReturnType<typeof useBuilder>;

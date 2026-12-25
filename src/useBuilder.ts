import { useEffect, useMemo, useRef, useState } from 'react';
import type { Edge, ReactFlowInstance } from '@xyflow/react';
import { layout, PART, runTests, wiresOf, type BuildEvent, type Point, type Step, type Test } from './build';
import type { Values } from './engine';
import type { CircuitNode } from './nodes';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const OFFLINE = 'No se pudo contactar a la IA. Revisa tu conexión e intenta de nuevo.';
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
}
const EMPTY: Session = { phase: 'idle', title: '', summary: '', steps: [], tests: [], complete: false, placed: 0, playing: true, test: 0, spot: -1, error: '' };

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

  /** `back` devuelve el tablero a como estaba. */
  const build = async (prompt: string, back: () => void) => {
    request.current?.abort();
    const control = request.current = new AbortController();
    undo.current ??= back; // al pedir otro diseño, "volver" sigue llevando al circuito del usuario
    memory.current = {};
    at.current = {};
    setNodes([]);
    setEdges([]);
    setSession({ ...EMPTY, phase: 'build' });

    const receive = (e: BuildEvent) => {
      if (e.type === 'plan') patch({ title: e.title, summary: e.summary });
      else if (e.type === 'step') patch(old => ({ steps: [...old.steps, e.step] }));
      else if (e.type === 'done') patch({ tests: e.tests, complete: true });
      else restore(e.error);
      return e.type === 'done' || e.type === 'error';
    };
    try {
      const r = await fetch('/api/build', { method: 'POST', body: JSON.stringify({ prompt }), signal: control.signal });
      if (!r.ok) return restore((await r.json()).error);
      const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
      for (let text = ''; ;) {
        const { value, done } = await reader.read();
        if (done) return restore('Se cortó la conexión antes de terminar el circuito. Intenta de nuevo.');
        const lines = (text + value).split('\n');
        text = lines.pop()!;
        for (const line of lines) if (receive(JSON.parse(line))) return;
      }
    } catch {
      if (!control.signal.aborted) restore(OFFLINE);
    }
  };

  // Dibuja las piezas colocadas. Si al llegar más piezas cambia la distribución, las anteriores se deslizan a su lugar.
  useEffect(() => {
    if (!busy) return;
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
        const was = old.find(n => n.id === step.id) ?? { id: step.id, type: step.kind, data: { name: step.id } };
        const className = !now ? '' : step === now ? 'landing' : step.id === now.a || step.id === now.b ? '' : 'dim';
        return { ...was, position: p[step.id], className };
      }));
      setEdges(wiresOf(shown).map(w => {
        const id = `${w.source}-${w.target}-${w.targetHandle}`;
        const forward = plan.at[w.source].x < plan.at[w.target].x;
        return {
          ...w, id, className: !now ? '' : w.target === now.id || w.source === now.id ? 'fresh' : 'dim',
          type: 'trace', data: forward ? { via: plan.lanes[id].map(l => p[l]) } : { back: true },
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
      const spots = steps.map(x => plan.at[x.id]);
      const left = Math.min(...spots.map(p => p.x)), top = Math.min(...spots.map(p => p.y));
      const w = Math.max(...spots.map(p => p.x)) + PART.w - left, h = Math.max(...spots.map(p => p.y)) + PART.h - top;
      const pad = 34, bar = 34; // `bar`: franja inferior para los botones de zoom
      const zoom = Math.min(1.25, (box.width - pad * 2) / w, (box.height - pad * 2 - bar) / h);
      const close = focus && zoom < .5 ? plan.at[focus] : undefined;
      flow.setCenter(close ? close.x + PART.w / 2 : left + w / 2, close ? close.y + PART.h / 2 : top + h / 2 + bar / 2 / zoom, { zoom: close ? .72 : zoom, duration: calm ? 0 : 500 });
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

  // Autoprueba: mueve los interruptores del tablero caso por caso.
  useEffect(() => {
    if (phase !== 'test') return;
    if (!s.test) memory.current = {};
    const inputs = steps.filter(x => x.kind === 'switch').map(x => x.id), bits = s.tests[s.test].in;
    setNodes(old => old.map(n => (inputs.includes(n.id) ? { ...n, data: { ...n.data, on: bits[inputs.indexOf(n.id)] === '1' } } : n)));
    const timer = setTimeout(() => patch(s.test + 1 < s.tests.length ? { test: s.test + 1 } : { phase: 'done' }), 900 / speed);
    return () => clearTimeout(timer);
  }, [phase, s.test, speed]);

  useEffect(() => () => request.current?.abort(), []);

  // Repetir vuelve a dibujar todo: solo se ofrece si el usuario no ha modificado el circuito.
  const same = nodes.length === steps.length && steps.every(x => nodes.some(n => n.id === x.id))
    && edges.map(e => e.id).sort().join() === wiresOf(steps).map(w => `${w.source}-${w.target}-${w.targetHandle}`).sort().join();

  return {
    ...s, plan, results, busy, speed, focus, same,
    waiting: phase === 'build' && !complete && placed >= steps.length,
    build, close, restore: () => restore(), canRestore: phase === 'done' && !!undo.current,
    setSpeed,
    toggle: () => patch({ playing: !playing }),
    /** Durante la construcción viaja a ese paso; después, solo muestra su explicación. */
    go: (n: number) => patch(phase === 'build' ? { placed: Math.max(1, Math.min(n, steps.length)), playing: false } : { spot: n - 1 === s.spot ? -1 : n - 1 }),
    skip: () => patch(phase === 'test' ? { phase: 'done' } : { placed: steps.length, playing: true }),
    replay: () => { memory.current = {}; patch({ phase: 'build', placed: 0, playing: true, spot: -1 }); },
  };
}
export type Builder = ReturnType<typeof useBuilder>;

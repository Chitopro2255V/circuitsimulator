import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { pickNearest } from './nearest';
import { Background, ConnectionMode, Controls, getViewportForBounds, Panel, ReactFlow, useEdgesState, useNodesState, type Connection, type Edge, type ReactFlowInstance } from '@xyflow/react';
import { across, hazards, nameParts, readValue, showValue, validAnalog, VALUES, valueOf, wireAmps, type Link, type Part, type PartKind } from './analog';
import { ANALOG_CHALLENGES, EXAMPLES, type AnalogChallenge, type Board, type Example, type Placed } from './analogBoards';
import { isMos, LiveContext, PART_NAMES, PartIcon, partTypes, SIZE, wireTypes, type PartNode } from './analogNodes';
import { Scope, type Trace } from './Scope';
import { useAnalog } from './useAnalog';

const toNodes = (b: Board): PartNode[] => b.parts.map(({ id, kind, x, y, value, on, rot }) => ({ id, type: kind, position: { x, y }, data: { value, on, rot } }));
const wire = ({ source, sourceHandle, target, targetHandle }: Link | Connection): Edge => ({ id: `${source}.${sourceHandle}-${target}.${targetHandle}`, type: 'wire', source, sourceHandle, target, targetHandle });

/** Un enlace compartido en modo analógico empieza con `#a=`. */
export const SHARED = '#a=';
function shared(): Board | undefined {
  if (!location.hash.startsWith(SHARED)) return;
  try {
    const { parts, links } = JSON.parse(atob(location.hash.slice(SHARED.length))) as Board;
    if (validAnalog(parts, links) && parts.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) return { parts, links };
  } catch { /* enlace dañado: usamos el ejemplo */ }
}
function loadSolved(): string[] {
  try { return JSON.parse(localStorage.getItem('solvedAnalog') ?? '[]'); } catch { return []; }
}

const GROUPS: [string, PartKind[]][] = [['Energía', ['source', 'ground']], ['Piezas', ['resistor', 'capacitor', 'led', 'switch']], ['Medir', ['voltmeter', 'ammeter']], ['Transistores', ['nmos', 'pmos']]];

/** Recorrido del control deslizante de cada pieza. Resistencias y capacitores cambian por potencias de diez. */
const SLIDE: Partial<Record<PartKind, { min: number; max: number; step: number; log?: boolean }>> = {
  source: { min: 0, max: 24, step: .5 }, resistor: { min: 0, max: 6, step: .05, log: true }, capacitor: { min: -8, max: -2, step: .05, log: true },
};

/** Valor, giro y medidas de la pieza elegida. */
function Inspector({ part, name, volts, amps, onChange, onTurn, onDelete }: { part: Part; name: string; volts: number; amps: number; onChange: (data: Partial<Part>) => void; onTurn: () => void; onDelete: () => void }) {
  const range = VALUES[part.kind], slide = SLIDE[part.kind], value = valueOf(part);
  const [draft, setDraft] = useState<string>();
  const typed = draft === undefined ? value : readValue(draft), ok = typed !== undefined && !!range && typed >= range.min && typed <= range.max;
  const kind = PART_NAMES[part.kind];
  return (
    <section className="inspect" aria-label={`${kind} ${name}`}>
      <h2>{kind === name ? kind : `${kind} ${name}`}</h2>
      {part.kind === 'led' ? <select aria-label="Color del LED" value={value > 2.5 ? 3 : 2} onChange={e => onChange({ value: Number(e.target.value) })}><option value={2}>Rojo, 2 V</option><option value={3}>Azul, 3 V</option></select>
        : range && slide && <>
          <input type="range" aria-label={`Ajustar ${name}`} min={slide.min} max={slide.max} step={slide.step} value={slide.log ? Math.log10(value) : value}
            onChange={e => { setDraft(undefined); const n = Number(e.target.value); onChange({ value: slide.log ? Number((10 ** n).toPrecision(2)) : n }); }} />
          <input className="value" aria-label={`Valor de ${name}`} aria-invalid={!ok} value={draft ?? showValue(value, range.unit, 6)}
            onChange={e => { const n = readValue(e.target.value); setDraft(e.target.value); if (n !== undefined && n >= range.min && n <= range.max) onChange({ value: n }); }} onBlur={() => { if (ok) setDraft(undefined); }} />
        </>}
      {part.kind === 'switch' && <button aria-pressed={!!part.on} onClick={() => onChange({ on: !part.on })}>{part.on ? 'Abrir' : 'Cerrar'}</button>}
      {!isMos(part.kind) && part.kind !== 'ground' && <button onClick={onTurn}>Girar</button>}
      <button onClick={onDelete}>Borrar</button>
      {!ok && range && slide ? <p className="oops">Escribe un valor entre {showValue(range.min, range.unit)} y {showValue(range.max, range.unit)}, por ejemplo {showValue(range.usual, range.unit)}.</p>
        : part.kind !== 'ground' && <p className="note">{showValue(Math.abs(volts), 'V')} entre sus extremos, {showValue(Math.abs(amps), 'A')}{Math.abs(volts * amps) > 1e-6 && `, ${showValue(Math.abs(volts * amps), 'W')}`}</p>}
    </section>
  );
}

export interface Incoming { board: Board; title: string; about: string }
interface Props { active: boolean; brand: ReactNode; incoming?: Incoming }

export default function Analog({ active, brand, incoming }: Props) {
  const first = useMemo(() => shared(), []);
  const [nodes, setNodes, onNodesChange] = useNodesState<PartNode>(toNodes(first ?? incoming?.board ?? EXAMPLES[0].board));
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>((first ?? incoming?.board ?? EXAMPLES[0].board).links.map(wire));
  const [flow, setFlow] = useState<ReactFlowInstance<PartNode, Edge>>();
  const [open, setOpen] = useState<{ title: string; about: string } | undefined>(first ? undefined : incoming ?? EXAMPLES[0]);
  const [challenge, setChallenge] = useState<AnalogChallenge>();
  const [running, setRunning] = useState(true), [speed, setSpeed] = useState(1);
  const [showScope, setShowScope] = useState(true), [showVolts, setShowVolts] = useState(true);
  const [shown, setShown] = useState<string[]>(), [hot, setHot] = useState<string>();
  const stage = useRef<HTMLDivElement>(null);

  const parts: Part[] = nodes.map(n => ({ id: n.id, kind: n.type!, value: n.data.value, on: n.data.on }));
  const links: Link[] = edges.map(({ source, sourceHandle, target, targetHandle }) => ({ source, sourceHandle, target, targetHandle }));
  const key = JSON.stringify([parts, links]);
  const { net, solution, history, resting, reset } = useAnalog(parts, links, { active, running, speed });
  const current = solution && Object.keys(solution.amps).length === net.parts.length && net.parts.every(p => p.id in solution.amps) ? solution : undefined;
  const names = useMemo(() => nameParts(parts), [key]);
  const warnings = current?.ok ? hazards(net.parts, current) : [];

  // Guarda el circuito del usuario antes de abrir otro encima.
  const loaded = useRef(first ? '' : key), [mine, setMine] = useState<{ nodes: PartNode[]; edges: Edge[] }>();
  /** Encuadra las piezas con sus medidas conocidas, sin esperar a que el tablero las mida. */
  const fit = () => {
    const box = stage.current?.querySelector('.react-flow')?.getBoundingClientRect();
    if (!flow || !box?.width || !nodes.length) return;
    const ends = nodes.map(n => { const [w, h] = SIZE(n.type!), tall = (n.data.rot ?? 0) % 2; return [n.position.x + (tall ? h : w) + (tall || isMos(n.type!) ? 84 : 0), // con su letrero al lado
       n.position.y + (tall ? w : h)]; });
    const x = Math.min(...nodes.map(n => n.position.x)) - 24, y = Math.min(...nodes.map(n => n.position.y)) - 34;
    const area = { x, y, width: Math.max(...ends.map(e => e[0])) - x, height: Math.max(...ends.map(e => e[1])) - y };
    flow.setViewport(getViewportForBounds(area, box.width, box.height, .2, 1.4, .08), { duration: 300 });
  };
  const [frame, setFrame] = useState(0); // cambia al abrir otro circuito
  useEffect(() => {
    if (!active) return;
    const wait = requestAnimationFrame(() => requestAnimationFrame(fit)); // espera a que el tablero mida su nuevo tamaño
    return () => cancelAnimationFrame(wait);
  }, [active, showScope, frame, !flow]);
  const load = (b: Board, about?: { title: string; about: string }, c?: AnalogChallenge) => {
    if (!challenge && nodes.length && loaded.current !== key) setMine({ nodes, edges });
    loaded.current = JSON.stringify([b.parts.map(({ id, kind, value, on }) => ({ id, kind, value, on })), b.links]);
    setNodes(toNodes(b)); setEdges(b.links.map(wire));
    setOpen(about); setChallenge(c); setShown(undefined); setSpeed(1); setRunning(true); setAnswer('');
    reset(); setFrame(frame + 1);
  };
  const example = (e: Example) => load(e.board, e);
  const recover = () => { setNodes(mine!.nodes); setEdges(mine!.edges); setMine(undefined); setOpen(undefined); setChallenge(undefined); setAnswer(''); reset(); setFrame(frame + 1); };
  const arrived = useRef(incoming);
  useEffect(() => { if (incoming && incoming !== arrived.current) load(incoming.board, incoming); arrived.current = incoming; }, [incoming]);

  const change = (id: string, data: Partial<PartNode['data']>) => setNodes(ns => ns.map(n => (n.id === id ? { ...n, data: { ...n.data, ...data } } : n)));
  const connect = (c: Connection) => {
    if (c.source === c.target && c.sourceHandle === c.targetHandle) return;
    const e = wire(c);
    setEdges(es => (es.some(x => x.id === e.id) ? es : [...es, e]));
  };
  const put = (kind: PartKind, clientX: number, clientY: number) => {
    const p = flow!.screenToFlowPosition({ x: clientX, y: clientY }), id = crypto.randomUUID();
    setNodes(ns => [...ns.map(n => (n.selected ? { ...n, selected: false } : n)), { id, type: kind, position: { x: p.x - 42, y: p.y - 24 }, data: {}, selected: true }]);
  };
  const add = (kind: PartKind) => {
    const r = stage.current!.querySelector('.react-flow')!.getBoundingClientRect(), near = (a: number, size: number) => a + size * (.35 + Math.random() * .3);
    put(kind, near(r.left, r.width), near(r.top, r.height));
  };
  const erase = (id: string) => { setNodes(ns => ns.filter(n => n.id !== id)); setEdges(es => es.filter(e => e.source !== id && e.target !== id)); };

  const picked = nodes.filter(n => n.selected), chosen = picked.length === 1 ? parts.find(p => p.id === picked[0].id) : undefined;
  const cut = picked.length ? [] : edges.filter(e => e.selected);
  const flows = current ? wireAmps(net, current) : [], volts = current ? Object.values(current.volts) : [];
  const tags = new Map<number, string>(); // un letrero de voltaje por nodo, en su primer cable
  if (showVolts) links.forEach((l, i) => { const n = net.node.get(`${l.source}.${l.sourceHandle}`); if (n !== undefined && !tags.has(n)) tags.set(n, edges[i].id); });
  const live = { solution: current, names, danger: new Set(warnings.map(w => w.id)), amps: Object.fromEntries(edges.map((e, i) => [e.id, flows[i]])), tags: new Set(tags.values()), top: Math.max(1, ...volts.map(Math.abs)) };

  const traces: Trace[] = parts.flatMap(p => {
    if (p.kind === 'ground') return [];
    const v: Trace = { key: `${p.id}:v`, id: p.id, of: 'v', name: p.kind === 'voltmeter' ? names[p.id] : `V de ${names[p.id]}` }, i: Trace = { key: `${p.id}:i`, id: p.id, of: 'i', name: p.kind === 'ammeter' ? names[p.id] : `I de ${names[p.id]}` };
    return p.kind === 'voltmeter' ? [v] : p.kind === 'ammeter' ? [i] : [v, i];
  });
  traces.sort((a, b) => Number(a.of === 'i') - Number(b.of === 'i')); // primero los voltajes
  const meters = traces.filter(t => parts.some(p => p.id === t.id && p.kind.endsWith('meter'))).map(t => t.key);

  const result = useMemo(() => challenge?.check(parts, links), [key, challenge]);
  const [done, setDone] = useState(loadSolved);
  useEffect(() => {
    if (!result?.ok || !challenge || done.includes(challenge.title)) return;
    const next = [...done, challenge.title];
    setDone(next);
    try { localStorage.setItem('solvedAnalog', JSON.stringify(next)); } catch { /* sin almacenamiento */ }
  }, [result, challenge, done]);

  const [answer, setAnswer] = useState(''), [asking, setAsking] = useState(false), [copied, setCopied] = useState(false);
  const ask = async () => {
    setAsking(true);
    setAnswer('');
    try {
      const r = await fetch('/api/explain', { method: 'POST', body: JSON.stringify({ analog: { parts, links }, challenge: challenge?.title }) });
      const data = await r.json();
      setAnswer(data.text ?? data.error);
    } catch {
      setAnswer('No se pudo contactar al tutor. Intenta de nuevo.');
    } finally { setAsking(false); }
  };
  const share = async () => {
    const placed: Placed[] = nodes.map(n => ({ id: n.id, kind: n.type!, x: Math.round(n.position.x), y: Math.round(n.position.y), ...n.data }));
    location.hash = SHARED + btoa(JSON.stringify({ parts: placed, links }));
    await navigator.clipboard.writeText(location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <LiveContext.Provider value={live}>
      <header>
        {brand}
        <div className="score"><span>{done.length} de {ANALOG_CHALLENGES.length} retos</span><progress aria-label="Retos analógicos superados" value={done.length} max={ANALOG_CHALLENGES.length} /></div>
        <button className="verb" aria-pressed={showScope} onClick={() => setShowScope(!showScope)}>Gráfica</button>
        <button className="verb" aria-pressed={showVolts} onClick={() => setShowVolts(!showVolts)}>Voltajes</button>
        <button onClick={() => load({ parts: [], links: [] })}>Vaciar</button>
        <button onClick={share}>{copied ? 'Enlace copiado' : 'Compartir'}</button>
      </header>
      <div className="layout">
        <nav aria-label="Componentes analógicos">
          {GROUPS.map(([title, kinds]) => [<h2 key={title}>{title}</h2>, ...kinds.map(k => (
            <button key={k} draggable onDragStart={e => e.dataTransfer.setData('part', k)} onClick={() => add(k)}><PartIcon kind={k} />{PART_NAMES[k]}</button>))])}
        </nav>
        <div className="stage" ref={stage}>
          <ReactFlow nodes={hot ? nodes.map(n => (n.id === hot ? { ...n, className: 'hot' } : n)) : nodes} edges={edges} nodeTypes={partTypes} edgeTypes={wireTypes} minZoom={.2} zIndexMode="manual"
            connectionMode={ConnectionMode.Loose} connectionRadius={28} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onEdgeClick={pickNearest(setEdges)} onConnect={connect} onInit={setFlow}
            onNodeClick={(_, n) => { if (n.type === 'switch') change(n.id, { on: !n.data.on }); }}
            onDrop={e => { e.preventDefault(); const k = e.dataTransfer.getData('part') as PartKind; if (flow && k in PART_NAMES) put(k, e.clientX, e.clientY); }} onDragOver={e => e.preventDefault()}
            deleteKeyCode={active ? ['Backspace', 'Delete'] : null} fitView fitViewOptions={{ maxZoom: 1.4, padding: .12 }}>
            <Background id="analog" gap={24} size={2} color="var(--line)" />
            <Controls orientation="horizontal" />
            {result?.ok && <Panel position="top-center" className="win">¡Reto superado!</Panel>}
            {solution && !solution.ok && <Panel position="bottom-center" className="win warn">No pude calcular este circuito. Revisa el último cambio.</Panel>}
          </ReactFlow>
          {chosen ? <Inspector key={chosen.id} part={chosen} name={names[chosen.id]} volts={current ? across(current, chosen) : 0} amps={current?.amps[chosen.id] ?? 0}
            onChange={d => change(chosen.id, d)} onTurn={() => change(chosen.id, { rot: ((picked[0].data.rot ?? 0) + 1) % 4 })} onDelete={() => erase(chosen.id)} />
            : cut.length ? <div className="inspect"><h2>{cut.length > 1 ? `${cut.length} cables` : 'Cable'}</h2><button onClick={() => setEdges(es => es.filter(e => !cut.includes(e)))}>Borrar</button></div>
            : <p className="inspect note">Toca una pieza para cambiar su valor o un cable para borrarlo. Arrastra de un punto a otro para poner un cable.</p>}
          {showScope && <Scope history={history} traces={traces} shown={shown ?? meters} onShown={setShown} running={running} resting={resting} onRun={() => setRunning(!running)} onReset={reset}
            speed={speed} onSpeed={setSpeed} onHot={setHot} onClose={() => { setShowScope(false); setHot(undefined); }} />}
        </div>
        <aside>
          {challenge ? <section className="goal"><h2>{challenge.title}</h2><p>{challenge.goal}</p><p className="note" role="status">{result!.ok ? '¡Lo lograste!' : result!.note}</p></section>
            : open ? <section className="goal"><h2>{open.title}</h2><p>{open.about}</p></section>
            : <section><h2>Cómo empezar</h2><p className="note">Agrega piezas y une sus puntos con cables. Pon una tierra: es el punto de 0 V desde donde se miden los demás. Toca una pieza para cambiar su valor.</p></section>}
          {!!warnings.length && <section className="alarm" role="status"><h2>Cuidado</h2>{warnings.map(w => <p key={w.id}>{w.text}</p>)}</section>}
          <section>
            {nodes.length > 1 && !net.grounded && <p className="note">Falta la tierra. Mientras tanto, los voltajes se miden desde el negativo de la fuente.</p>}
            <button className="wide" onClick={ask} disabled={asking || !nodes.length}>{asking ? 'Pensando…' : challenge ? 'Pedir una pista' : 'Explicar mi circuito'}</button>
            {answer && <p className="tutor" role="status">{answer}</p>}
          </section>
          <section>
            <h2>Ejemplos</h2>
            {mine && <button className="wide" onClick={recover}>Volver a mi circuito</button>}
            {EXAMPLES.map(e => <button key={e.title} className={`card ${open?.title === e.title ? 'sel' : ''}`} onClick={() => example(e)}>{e.title}</button>)}
          </section>
          <section>
            <h2>Retos</h2>
            {ANALOG_CHALLENGES.map(c => <button key={c.title} className={`card ${challenge === c ? 'sel' : ''}`} onClick={() => load(c.board, undefined, c)}>
              {c.title}{done.includes(c.title) && <svg className="check" viewBox="0 0 16 16" role="img" aria-label="Superado"><path d="M3 8.5L6.5 12L13 4.5" /></svg>}</button>)}
          </section>
        </aside>
      </div>
    </LiveContext.Provider>
  );
}

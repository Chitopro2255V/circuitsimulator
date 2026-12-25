import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ReactFlow, Background, Controls, Panel, addEdge, useNodesState, useEdgesState, type Connection, type Edge, type ReactFlowInstance } from '@xyflow/react';
import { CHALLENGES, type Challenge } from './challenges';
import { evaluate, labelParts, truthTable, type Chip, type Gate, type Kind, type Values } from './engine';
import { edgeTypes, nodeTypes, GateSymbol, NAMES, ValuesContext, type CircuitNode } from './nodes';
import { BuildDock, BuildOverlay } from './Builder';
import { useBuilder } from './useBuilder';
import { fromVerilog, toVerilog } from './verilog';
import { VerilogPanel } from './VerilogPanel';

const node = (id: string, type: Kind, x: number, y: number): CircuitNode => ({ id, type, position: { x, y }, data: {} });
const edge = (source: string, target: string, targetHandle: string): Edge => ({ id: `${source}-${target}-${targetHandle}`, source, target, targetHandle });

function load(): { nodes: CircuitNode[]; edges: Edge[] } {
  try {
    if (location.hash.length > 1) return JSON.parse(decodeURIComponent(atob(location.hash.slice(1))));
  } catch { /* enlace dañado: usamos el ejemplo */ }
  return {
    nodes: [node('s1', 'switch', 0, 0), node('s2', 'switch', 0, 130), node('g', 'and', 220, 65), node('l', 'led', 440, 68)],
    edges: [edge('s1', 'g', 'a'), edge('s2', 'g', 'b'), edge('g', 'l', 'a')],
  };
}
const initial = load();

const kindsIn = (gates: Gate[]): Kind[] => gates.flatMap(g => g.chip ? kindsIn(g.chip.gates) : [g.kind]);

function loadChips(): Chip[] {
  try { return JSON.parse(localStorage.getItem('chips') ?? '[]'); } catch { return []; }
}

function loadSolved(): string[] {
  try { return JSON.parse(localStorage.getItem('solved') ?? '[]'); } catch { return []; }
}

export default function App() {
  const [nodes, setNodes, onNodesChange] = useNodesState<CircuitNode>(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initial.edges);
  const [copied, setCopied] = useState(false);
  const previous = useRef<Values>({});

  const { values, stable } = useMemo(() => evaluate(
    nodes.map(n => ({ id: n.id, kind: n.type!, on: n.data.on, chip: n.data.chip })), edges, previous.current), [nodes, edges]);
  previous.current = values;

  // Interruptores (A, B…) y LEDs (Q1, Q2…) se nombran de arriba hacia abajo, salvo que ya tengan nombre.
  const ordered = (kind: Kind) => nodes.filter(n => n.type === kind).sort((a, b) => a.position.y - b.position.y).map(n => n.id);
  const inputs = ordered('switch'), outputs = ordered('led');
  const labels = labelParts([...inputs, ...outputs].map(id => nodes.find(n => n.id === id)!).map(n => ({ id: n.id, kind: n.type!, name: n.data.name })));
  const gates = nodes.map(n => ({ id: n.id, kind: n.type!, on: n.data.on, chip: n.data.chip, name: n.data.name }));
  const wires = edges.map(({ source, sourceHandle, target, targetHandle }) => ({ source, sourceHandle, target, targetHandle }));
  const table = inputs.length && inputs.length <= 4 && outputs.length ? truthTable(gates, edges, inputs, outputs) : null;

  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const start = (c: Challenge | null) => {
    builder.close();
    setChallenge(c);
    setAnswer('');
    if (!c) return;
    setTitle(undefined);
    previous.current = {};
    setEdges([]);
    setNodes([
      ...Array.from({ length: c.inputs }, (_, i) => node(`in${i}`, 'switch', 0, i * 120)),
      ...Array.from({ length: c.outputs }, (_, i) => node(`out${i}`, 'led', 500, i * 120 + 40)),
    ]);
  };

  const sameShape = !!challenge && inputs.length === challenge.inputs && outputs.length === challenge.outputs;
  const passed = sameShape && table
    ? table.filter(r => challenge!.solve(r.in).every((v, i) => v === r.out[i])).length : 0;
  const banned = challenge && kindsIn(gates).some(k => !['switch', 'led', ...challenge.allowed].includes(k));
  const solved = !!table && sameShape && !banned && passed === table.length;

  // Cada entrada acepta un solo cable: el nuevo reemplaza al anterior.
  const onConnect = useCallback((c: Connection) => setEdges(es =>
    addEdge(c, es.filter(e => !(e.target === c.target && e.targetHandle === c.targetHandle)))), [setEdges]);

  const add = (kind: Kind) => setNodes(ns => [...ns, node(crypto.randomUUID(), kind, 100 + Math.random() * 200, 200 + Math.random() * 100)]);

  const [flow, setFlow] = useState<ReactFlowInstance<CircuitNode, Edge>>();
  const builder = useBuilder({ nodes, edges, flow, memory: previous, setNodes, setEdges });
  // Espera dos cuadros: uno para que React dibuje y otro para que el tablero mida su nuevo tamaño.
  const fit = () => requestAnimationFrame(() => requestAnimationFrame(() => flow?.fitView({ maxZoom: 1.3, duration: 300 })));
  /** Deja el tablero libre para otro circuito y devuelve cómo recuperar el actual. */
  const leave = (name?: string) => {
    const back = { nodes, edges, challenge, title };
    setChallenge(null); // ni la IA ni el código pegado resuelven retos por ti
    setAnswer('');
    setTitle(name);
    return () => { setNodes(back.nodes); setEdges(back.edges); setChallenge(back.challenge); setTitle(back.title); fit(); };
  };
  const build = (prompt: string) => { builder.build(prompt, leave()); };

  // Verilog: el código se genera con las piezas del tablero y se actualiza con cada cambio.
  const [title, setTitle] = useState<string>();
  const [showCode, setShowCode] = useState(false);
  const [hot, setHot] = useState<string[]>([]); // piezas señaladas desde el código o desde el tablero
  const ends = [...inputs, ...outputs];
  const circuit = { gates: [...ends.map(id => gates.find(g => g.id === id)!), ...gates.filter(g => !ends.includes(g.id))].map(({ on, ...g }) => g), wires };
  const verilog = showCode ? toVerilog({ ...circuit, inputs, outputs }, title) : null;
  const lit = hot.length || !builder.busy || !builder.focus ? hot : [builder.focus];
  const opened = useRef(false);
  useEffect(() => { // el panel cambia el tamaño del tablero: volvemos a encuadrarlo
    if (showCode) document.querySelector('.stage')?.scrollIntoView(); // en un teléfono, tablero y código comparten pantalla
    if (opened.current !== showCode && !builder.busy) fit();
    opened.current = showCode;
  }, [showCode]);
  useEffect(() => { if (builder.busy) document.querySelector('.stage')?.scrollIntoView(); }, [builder.busy]); // que la construcción no ocurra fuera de la vista
  useEffect(() => { if (builder.title && builder.source === 'ia') setTitle(builder.title); }, [builder.title]);
  const draw = (code: string) => {
    const r = fromVerilog(code);
    if (r.error !== undefined) return r.error;
    const count = (...kinds: string[]) => r.steps.filter(s => kinds.includes(s.kind)).length;
    builder.draw({ title: r.title, steps: r.steps, summary: `Tu código quedó dibujado. Entradas: ${count('switch')}. Salidas: ${count('led')}. Piezas entre ellas: ${r.steps.length - count('switch', 'led')}.` }, leave(r.title));
  };
  // Al mover una pieza, sus cables dejan los carriles y vuelven a la curva normal.
  const unroute = (moved: CircuitNode[]) => setEdges(es => es.map(e =>
    e.type === 'trace' && moved.some(n => n.id === e.source || n.id === e.target) ? { ...e, type: undefined, data: undefined } : e));
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const kind = e.dataTransfer.getData('kind') as Kind;
    if (!flow || !(kind in NAMES)) return;
    const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    setNodes(ns => [...ns, node(crypto.randomUUID(), kind, p.x - 43, p.y - 30)]);
  };

  const [answer, setAnswer] = useState('');
  const [asking, setAsking] = useState(false);
  const ask = async () => {
    setAsking(true);
    setAnswer('');
    try {
      const r = await fetch('/api/explain', { method: 'POST', body: JSON.stringify({
        gates: [...nodes].sort((a, b) => a.position.y - b.position.y).map(n => ({ id: n.id, kind: n.type, chip: n.data.chip, name: n.data.name })),
        wires,
        challenge: challenge?.title,
      }) });
      const data = await r.json();
      setAnswer(data.text ?? data.error);
    } catch {
      setAnswer('No se pudo contactar al tutor. Intenta de nuevo.');
    } finally { setAsking(false); }
  };

  const share = async () => {
    location.hash = btoa(encodeURIComponent(JSON.stringify({
      nodes: nodes.map(({ id, type, position, data }) => ({ id, type, position, data })), edges,
    })));
    await navigator.clipboard.writeText(location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const signal = (e: Edge) => e.sourceHandle ? `${e.source}:${e.sourceHandle}` : e.source;
  const [done, setDone] = useState(loadSolved);
  useEffect(() => {
    if (!solved || !challenge || done.includes(challenge.title)) return;
    const next = [...done, challenge.title];
    setDone(next);
    try { localStorage.setItem('solved', JSON.stringify(next)); } catch { /* sin almacenamiento */ }
  }, [solved, challenge, done]);

  const [chips, setChips] = useState(loadChips);
  const [chipName, setChipName] = useState('');
  const storeChips = (next: Chip[]) => {
    setChips(next);
    try { localStorage.setItem('chips', JSON.stringify(next)); } catch { /* sin almacenamiento */ }
  };
  const saveChip = () => {
    const name = chipName.trim();
    storeChips([...chips.filter(c => c.name !== name), {
      name, inputs, outputs,
      gates: gates.map(({ on, ...g }) => g),
      wires,
    }]);
    setChipName('');
  };
  const addChip = (chip: Chip) => setNodes(ns => [...ns,
    { ...node(crypto.randomUUID(), 'chip', 150 + Math.random() * 150, 150 + Math.random() * 150), data: { chip } }]);
  const usable = chips.filter(c => !challenge || kindsIn(c.gates).every(k => ['switch', 'led', ...challenge.allowed].includes(k)));

  const parts = (Object.keys(NAMES) as Kind[]).filter(k => k !== 'chip').filter(k => !challenge || ['switch', 'led', ...challenge.allowed].includes(k));

  const isEnd = (k: Kind) => k === 'switch' || k === 'led';
  const tile = (k: Kind) => (
    <button key={k} draggable onDragStart={e => e.dataTransfer.setData('kind', k)} onClick={() => add(k)}>
      <GateSymbol kind={k} />{NAMES[k]}
    </button>
  );

  return (
    <ValuesContext.Provider value={{ values, labels, nets: verilog?.nets ?? {} }}>
      <header>
        <svg className="logo" viewBox="0 0 32 32" aria-hidden><rect width="32" height="32" rx="8" /><path d="M4 12H10M4 20H10M23 16H28M10 8H15A8 8 0 0 1 15 24H10Z" /></svg>
        <h1>Laboratorio lógico</h1>
        <div className="score"><span>{done.length} de {CHALLENGES.length} retos</span><progress aria-label="Retos superados" value={done.length} max={CHALLENGES.length} /></div>
        <button className="verb" aria-pressed={showCode} onClick={() => setShowCode(!showCode)}>Verilog</button>
        <button disabled={builder.busy} onClick={() => { builder.close(); setTitle(undefined); setNodes([]); setEdges([]); }}>Vaciar</button>
        <button disabled={builder.busy} onClick={share}>{copied ? 'Enlace copiado' : 'Compartir'}</button>
      </header>
      <div className={`layout ${verilog ? 'split' : ''}`}>
        <nav aria-label="Componentes" inert={builder.busy}>
          <h2>Señales</h2>
          {parts.filter(isEnd).map(tile)}
          <h2>Compuertas</h2>
          {parts.filter(k => !isEnd(k)).map(tile)}
          {!!usable.length && <h2>Mis chips</h2>}
          {usable.map(c => (
            <div key={c.name} className="mine">
              <button onClick={() => addChip(c)}><GateSymbol kind="chip" />{c.name}</button>
              <button className="x" aria-label={`Borrar chip ${c.name}`} onClick={() => storeChips(chips.filter(x => x !== c))}>×</button>
            </div>
          ))}
        </nav>
        <div className="stage">
        <ReactFlow nodes={verilog && lit.length ? nodes.map(n => (lit.includes(n.id) ? { ...n, className: `${n.className ?? ''} hot` } : n)) : nodes} edges={edges.map(e => ({ ...e, animated: !!values[signal(e)] && e.className !== 'fresh', className: `${e.className ?? ''} ${values[signal(e)] ? 'live' : ''}` }))}
          nodeTypes={nodeTypes} edgeTypes={edgeTypes} minZoom={0.15}
          nodesDraggable={!builder.busy} nodesConnectable={!builder.busy} onNodeMouseEnter={(_, n) => setHot([n.id])} onNodeMouseLeave={() => setHot([])} onNodeDragStart={(_, n, all) => unroute([n, ...all])} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect}
          onInit={setFlow} onDrop={onDrop} onDragOver={e => e.preventDefault()}
          deleteKeyCode={builder.busy ? null : ['Backspace', 'Delete']} fitView fitViewOptions={{ maxZoom: 1.3 }}>
          <Background gap={24} size={2} color="var(--line)" />
          <Controls orientation="horizontal" />
          <BuildOverlay builder={builder} nodes={nodes} />
          {solved && <Panel position="top-center" className="win">¡Reto superado!</Panel>}
          {!stable && <Panel position="bottom-center" className="win warn">Este circuito oscila: revisa los bucles.</Panel>}
        </ReactFlow>
        <BuildDock builder={builder} onBuild={build} />
        </div>
        {verilog ? <aside className="editor">
          <VerilogPanel verilog={verilog} circuit={circuit} title={title} values={values} hot={lit} onHot={setHot} busy={builder.busy} onDraw={draw} onClose={() => { setShowCode(false); setHot([]); }} />
        </aside> : <aside inert={builder.busy}>
          {challenge && <section className="goal">
            <h2>{challenge.title}</h2>
            <p>{challenge.goal}</p>
            <p className="note">{!sameShape ? `Necesitas ${challenge.inputs} interruptores y ${challenge.outputs} LED.`
              : banned ? 'Hay una compuerta no permitida.' : `${passed} de ${table!.length} casos correctos.`}</p>
            {sameShape && <progress aria-label="Casos correctos" value={banned ? 0 : passed} max={table!.length} />}
          </section>}
          <section>
            <h2>Tabla de verdad</h2>
            {table ? (
              <table>
                <thead><tr>{[...inputs, ...outputs].map(id => <th key={id}>{labels[id]}</th>)}</tr></thead>
                <tbody>{table.map((r, i) => (
                  <tr key={i} className={r.in.every((v, j) => v === !!values[inputs[j]]) ? 'now' : ''}>
                    {[...r.in, ...r.out].map((v, j) => <td key={j} className={`${v ? 'one' : ''} ${j === r.in.length ? 'out' : ''}`}>{v ? 1 : 0}</td>)}
                  </tr>
                ))}</tbody>
              </table>
            ) : <p className="note">{inputs.length > 4 ? 'La tabla se muestra con un máximo de 4 interruptores.' : 'Agrega de 1 a 4 interruptores y al menos un LED.'}</p>}
            <button className="wide" onClick={ask} disabled={asking || !nodes.length || builder.busy}>
              {asking ? 'Pensando…' : challenge ? 'Pedir una pista' : 'Explicar mi circuito'}
            </button>
            {answer && <p className="tutor" role="status">{answer}</p>}
          </section>
          <section>
            <h2>Retos</h2>
            <button className={`card ${challenge ? '' : 'sel'}`} onClick={() => start(null)}>Modo libre</button>
            {CHALLENGES.map(c => (
              <button key={c.title} className={`card ${challenge === c ? 'sel' : ''}`} onClick={() => start(c)}>
                {c.title}{done.includes(c.title) && <svg className="check" viewBox="0 0 16 16" role="img" aria-label="Superado"><path d="M3 8.5L6.5 12L13 4.5" /></svg>}
              </button>
            ))}
          </section>
          <section>
            <h2>Crear chip</h2>
            <input value={chipName} maxLength={16} aria-label="Nombre del chip" placeholder="Nombre, ej. Sumador" onChange={e => setChipName(e.target.value)} />
            <button className="wide" onClick={saveChip} disabled={!chipName.trim() || !inputs.length || !outputs.length}>Guardar este circuito como chip</button>
          </section>
        </aside>}
      </div>
    </ValuesContext.Provider>
  );
}

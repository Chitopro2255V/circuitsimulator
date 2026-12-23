import { useCallback, useMemo, useRef, useState } from 'react';
import { ReactFlow, Background, Controls, Panel, addEdge, useNodesState, useEdgesState, type Connection, type Edge } from '@xyflow/react';
import { CHALLENGES, type Challenge } from './challenges';
import { evaluate, truthTable, type Kind, type Values } from './engine';
import { nodeTypes, NAMES, ValuesContext, type CircuitNode } from './nodes';

const node = (id: string, type: Kind, x: number, y: number): CircuitNode => ({ id, type, position: { x, y }, data: {} });
const edge = (source: string, target: string, targetHandle: string): Edge => ({ id: `${source}-${target}-${targetHandle}`, source, target, targetHandle });

function load(): { nodes: CircuitNode[]; edges: Edge[] } {
  try {
    if (location.hash.length > 1) return JSON.parse(atob(location.hash.slice(1)));
  } catch { /* enlace dañado: usamos el ejemplo */ }
  return {
    nodes: [node('s1', 'switch', 0, 0), node('s2', 'switch', 0, 130), node('g', 'and', 220, 65), node('l', 'led', 440, 68)],
    edges: [edge('s1', 'g', 'a'), edge('s2', 'g', 'b'), edge('g', 'l', 'a')],
  };
}
const initial = load();

export default function App() {
  const [nodes, setNodes, onNodesChange] = useNodesState<CircuitNode>(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initial.edges);
  const [copied, setCopied] = useState(false);
  const previous = useRef<Values>({});

  const { values, stable } = useMemo(() => evaluate(
    nodes.map(n => ({ id: n.id, kind: n.type!, on: n.data.on })), edges, previous.current), [nodes, edges]);
  previous.current = values;

  // Interruptores (A, B…) y LEDs (Q1, Q2…) se nombran de arriba hacia abajo.
  const ordered = (kind: Kind) => nodes.filter(n => n.type === kind).sort((a, b) => a.position.y - b.position.y).map(n => n.id);
  const inputs = ordered('switch'), outputs = ordered('led');
  const labels = Object.fromEntries([
    ...inputs.map((id, i) => [id, String.fromCharCode(65 + i)]),
    ...outputs.map((id, i) => [id, `Q${i + 1}`]),
  ]);
  const gates = nodes.map(n => ({ id: n.id, kind: n.type!, on: n.data.on }));
  const table = inputs.length && inputs.length <= 4 && outputs.length ? truthTable(gates, edges, inputs, outputs) : null;

  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const start = (c: Challenge | null) => {
    setChallenge(c);
    if (!c) return;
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
  const banned = challenge && nodes.some(n => !['switch', 'led', ...challenge.allowed].includes(n.type!));
  const solved = !!table && sameShape && !banned && passed === table.length;

  // Cada entrada acepta un solo cable: el nuevo reemplaza al anterior.
  const onConnect = useCallback((c: Connection) => setEdges(es =>
    addEdge(c, es.filter(e => !(e.target === c.target && e.targetHandle === c.targetHandle)))), [setEdges]);

  const add = (kind: Kind) => setNodes(ns => [...ns, node(crypto.randomUUID(), kind, 100 + Math.random() * 200, 200 + Math.random() * 100)]);

  const share = async () => {
    location.hash = btoa(JSON.stringify({
      nodes: nodes.map(({ id, type, position, data }) => ({ id, type, position, data })), edges,
    }));
    await navigator.clipboard.writeText(location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <ValuesContext.Provider value={{ values, labels }}>
      <div className="layout">
      <ReactFlow nodes={nodes} edges={edges.map(e => ({ ...e, className: values[e.source] ? 'live' : '' }))}
        nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
        onConnect={onConnect} deleteKeyCode={['Backspace', 'Delete']} fitView fitViewOptions={{ maxZoom: 1.2 }}>
        <Background gap={20} />
        <Controls />
        <Panel position="top-left" className="toolbar">
          {(Object.keys(NAMES) as Kind[]).filter(k => !challenge || ['switch', 'led', ...challenge.allowed].includes(k)).map(k => <button key={k} onClick={() => add(k)}>+ {NAMES[k]}</button>)}
          <button onClick={() => { setNodes([]); setEdges([]); }}>Vaciar</button>
          <button onClick={share}>{copied ? 'Enlace copiado' : 'Compartir'}</button>
        </Panel>
        {!stable && <Panel position="bottom-center" className="warn">Este circuito oscila: revisa las conexiones en bucle.</Panel>}
      </ReactFlow>
      <aside>
        <h2>Retos</h2>
        <select value={challenge?.title ?? ''} onChange={e => start(CHALLENGES.find(c => c.title === e.target.value) ?? null)}>
          <option value="">Modo libre</option>
          {CHALLENGES.map(c => <option key={c.title}>{c.title}</option>)}
        </select>
        {challenge && <>
          <p>{challenge.goal} Permitido: {challenge.allowed.map(k => NAMES[k]).join(', ')}.</p>
          <p className={solved ? 'ok' : ''}>{solved ? '¡Reto superado!'
            : !sameShape ? `Necesitas ${challenge.inputs} interruptores y ${challenge.outputs} LED.`
            : banned ? 'Hay una compuerta no permitida.'
            : `${passed} de ${table!.length} casos correctos.`}</p>
        </>}
        <h2>Tabla de verdad</h2>
        {table ? (
          <table>
            <thead><tr>{[...inputs, ...outputs].map(id => <th key={id}>{labels[id]}</th>)}</tr></thead>
            <tbody>{table.map((r, i) => (
              <tr key={i} className={r.in.every((v, j) => v === !!values[inputs[j]]) ? 'now' : ''}>
                {[...r.in, ...r.out].map((v, j) => <td key={j}>{v ? 1 : 0}</td>)}
              </tr>
            ))}</tbody>
          </table>
        ) : <p>Agrega de 1 a 4 interruptores y al menos un LED.</p>}
      </aside>
      </div>
    </ValuesContext.Provider>
  );
}

import { createContext, useContext } from 'react';
import { BaseEdge, Handle, NodeToolbar, Position, useReactFlow, useViewportStore, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react';
import { chipSize, PART, type Point } from './build';
import { isInput, labelParts, type Chip, type Kind, type Values } from './engine';

export type CircuitNode = Node<{ on?: boolean; chip?: Chip; name?: string }, Kind>;
/** `onInside` abre los transistores de una NOT o una NAND. */
export const ValuesContext = createContext<{ values: Values; labels: Record<string, string>; nets: Record<string, string>; onInside?: (id: string) => void }>({ values: {}, labels: {}, nets: {} });
export const NAMES: Record<Kind, string> = { switch: 'Interruptor', and: 'AND', or: 'OR', not: 'NOT', nand: 'NAND', nor: 'NOR', xor: 'XOR', led: 'LED', clock: 'Reloj', dff: 'Flip-flop D', chip: 'Chip' };

const AND = 'M10 5H35A20 20 0 0 1 35 45H10Z', OR = 'M9 5Q37 5 57 25Q37 45 9 45Q21 25 9 5Z';
const circle = (x: number) => `M${x - 4} 25a4 4 0 1 0 8 0a4 4 0 1 0 -8 0`;
const SYMBOL: Record<Exclude<Kind, 'switch' | 'led' | 'chip' | 'clock' | 'dff'>, { d: string; end: number; extra?: string }> = {
  and: { d: AND, end: 55 },
  nand: { d: AND + circle(59), end: 63 },
  or: { d: OR, end: 57 },
  nor: { d: OR + circle(61), end: 65 },
  xor: { d: OR, end: 57, extra: 'M3 5Q15 25 3 45' },
  not: { d: 'M10 7L48 25L10 43Z' + circle(52), end: 56 },
};

const WAVE = 'M0 17H8V3H22V17H36V3H50V17H56';

export function GateSymbol({ kind }: { kind: Kind }) {
  if (kind === 'switch') return <svg viewBox="0 0 72 50"><rect x="14" y="13" width="44" height="24" rx="12" /><circle cx="46" cy="25" r="8" /></svg>;
  if (kind === 'led') return <svg viewBox="0 0 72 50"><circle cx="36" cy="25" r="17" /></svg>;
  if (kind === 'chip') return <svg viewBox="0 0 72 50"><rect x="16" y="6" width="40" height="38" rx="3" /><path d="M4 16H16M4 34H16M56 25H68" /></svg>;
  if (kind === 'clock') return <svg viewBox="0 0 72 50"><rect x="8" y="7" width="56" height="36" rx="10" /><path className="lead" transform="translate(16 17) scale(.72 .8)" d={WAVE} /></svg>;
  if (kind === 'dff') return <svg viewBox="0 0 72 50"><path className="lead" d="M0 16.7H14M0 33.3H14M58 25H72" /><path d="M14 3H58V47H14Z" /><path className="lead" d="M14 27.8L23 33.3L14 38.8" /><text x="19" y="21">D</text><text x="45" y="29.5">Q</text></svg>;
  const { d, end, extra } = SYMBOL[kind];
  const leads = kind === 'not' ? 'M0 25H10' : 'M0 16.7H15M0 33.3H15';
  return <svg viewBox="0 0 72 50"><path className="lead" d={`${leads}M${end} 25H72`} /><path d={d} />{extra && <path className="lead" d={extra} />}</svg>;
}

/** Nombres de los pines de un chip, según las etiquetas de su circuito interno. */
export const pinLabels = (c: Chip) => labelParts([...c.inputs, ...c.outputs].flatMap(id => c.gates.find(g => g.id === id) ?? []));

function GateNode({ id, type, data, selected }: NodeProps<CircuitNode>) {
  const { values, labels, nets, onInside } = useContext(ValuesContext);
  const close = useViewportStore(s => s.transform[2] > 1.75); // al acercarse, las compuertas ofrecen verse por dentro
  const live = values[id];
  const { updateNodeData } = useReactFlow();
  const inputs = isInput({ kind: type }) ? [] : type === 'not' || type === 'led' ? ['a'] : ['a', 'b'];

  if (data.chip) {
    const { name, inputs: ins, outputs: outs } = data.chip;
    const { w, h } = chipSize(data.chip), names = pinLabels(data.chip);
    const pins = (count: number, side: 'i' | 'o') => Array.from({ length: count }, (_, i) => (
      <Handle key={side + i} id={side + i} type={side === 'i' ? 'target' : 'source'}
        position={side === 'i' ? Position.Left : Position.Right} style={{ top: `${((i + 1) * 100) / (count + 1)}%` }}>
        <span className={side}>{names[side === 'i' ? ins[i] : outs[i]]}</span>
      </Handle>
    ));
    return <div className="chip" style={{ width: w, height: h }}>{pins(ins.length, 'i')}<b>{name}</b>{pins(outs.length, 'o')}</div>;
  }

  return (
    <div className={`gate ${type} ${live ? 'live' : ''}`} title={NAMES[type]}>
      {inputs.map((h, i) => (
        <Handle key={h} id={h} type="target" position={Position.Left} style={{ top: `${((i + 1) * 100) / (inputs.length + 1)}%` }} />
      ))}
      {onInside && (type === 'not' || type === 'nand') && <NodeToolbar isVisible={selected || close} offset={14}><button className="peek" onClick={() => onInside(id)}>Ver por dentro</button></NodeToolbar>}
      {labels[id] && <small>{labels[id]}</small>}
      {type === 'switch' ? (
        <button className="lever nodrag" aria-label={`Interruptor ${labels[id]}`} aria-pressed={!!data.on}
          onClick={() => updateNodeData(id, { on: !data.on })}><i />{data.on ? '1' : '0'}</button>
      ) : type === 'clock' ? (
        <button className="lever tick nodrag" aria-label={`Reloj ${labels[id]}: mover un flanco`} aria-pressed={!!data.on}
          onClick={() => updateNodeData(id, { on: !data.on })}><svg viewBox="-2 0 60 20" aria-hidden><path d={WAVE} /></svg>{data.on ? '1' : '0'}</button>
      ) : type === 'led' ? <div className="bulb" /> : <><GateSymbol kind={type} /><b>{type === 'dff' ? 'FF' : NAMES[type]} {nets[id] ?? data.name}</b></>}
      {type !== 'led' && <Handle type="source" position={Position.Right} />}
    </div>
  );
}

export const nodeTypes = Object.fromEntries(Object.keys(NAMES).map(k => [k, GateNode]));

/** Cable que sigue los carriles reservados por `layout()`, como una pista de circuito impreso. */
function TraceEdge({ sourceX, sourceY, targetX, targetY, data, style }: EdgeProps<Edge<{ via?: (Point & { w?: number })[]; back?: boolean }>>) {
  let d = `M${sourceX} ${sourceY}`, x = sourceX, y = sourceY;
  const to = (nx: number, ny: number) => { const m = (x + nx) / 2; d += `C${m} ${y} ${m} ${ny} ${nx} ${ny}`; x = nx; y = ny; };
  for (const v of data?.via ?? []) { to(v.x, v.y); x += v.w ?? PART.w; d += `H${x}`; }
  if (data?.back) { // la realimentación rodea las piezas por debajo
    const low = Math.max(sourceY, targetY) + 62;
    d += `C${x + 46} ${y} ${x + 46} ${low} ${x} ${low}H${targetX}C${targetX - 46} ${low} ${targetX - 46} ${targetY} ${targetX} ${targetY}`;
  } else to(targetX, targetY);
  return <BaseEdge path={d} style={style} />;
}
export const edgeTypes = { trace: TraceEdge };

import { createContext, useContext } from 'react';
import { Handle, Position, useReactFlow, type Node, type NodeProps } from '@xyflow/react';
import type { Kind, Values } from './engine';

export type CircuitNode = Node<{ on?: boolean }, Kind>;
export const ValuesContext = createContext<{ values: Values; labels: Record<string, string> }>({ values: {}, labels: {} });
export const NAMES: Record<Kind, string> = { switch: 'Interruptor', and: 'AND', or: 'OR', not: 'NOT', nand: 'NAND', nor: 'NOR', xor: 'XOR', led: 'LED' };

const AND = 'M10 5H35A20 20 0 0 1 35 45H10Z', OR = 'M9 5Q37 5 57 25Q37 45 9 45Q21 25 9 5Z';
const circle = (x: number) => `M${x - 4} 25a4 4 0 1 0 8 0a4 4 0 1 0 -8 0`;
const SYMBOL: Record<Exclude<Kind, 'switch' | 'led'>, { d: string; end: number; extra?: string }> = {
  and: { d: AND, end: 55 },
  nand: { d: AND + circle(59), end: 63 },
  or: { d: OR, end: 57 },
  nor: { d: OR + circle(61), end: 65 },
  xor: { d: OR, end: 57, extra: 'M3 5Q15 25 3 45' },
  not: { d: 'M10 7L48 25L10 43Z' + circle(52), end: 56 },
};

export function GateSymbol({ kind }: { kind: Kind }) {
  if (kind === 'switch') return <svg viewBox="0 0 72 50"><rect x="14" y="13" width="44" height="24" rx="12" /><circle cx="46" cy="25" r="8" /></svg>;
  if (kind === 'led') return <svg viewBox="0 0 72 50"><circle cx="36" cy="25" r="17" /></svg>;
  const { d, end, extra } = SYMBOL[kind];
  const leads = kind === 'not' ? 'M0 25H10' : 'M0 16.7H15M0 33.3H15';
  return <svg viewBox="0 0 72 50"><path className="lead" d={`${leads}M${end} 25H72`} /><path d={d} />{extra && <path className="lead" d={extra} />}</svg>;
}

function GateNode({ id, type, data }: NodeProps<CircuitNode>) {
  const { values, labels } = useContext(ValuesContext);
  const live = values[id];
  const { updateNodeData } = useReactFlow();
  const inputs = type === 'switch' ? [] : type === 'not' || type === 'led' ? ['a'] : ['a', 'b'];

  return (
    <div className={`gate ${type} ${live ? 'live' : ''}`} title={NAMES[type]}>
      {inputs.map((h, i) => (
        <Handle key={h} id={h} type="target" position={Position.Left} style={{ top: `${((i + 1) * 100) / (inputs.length + 1)}%` }} />
      ))}
      {labels[id] && <small>{labels[id]}</small>}
      {type === 'switch' ? (
        <button className="lever nodrag" aria-label={`Interruptor ${labels[id]}`} aria-pressed={!!data.on}
          onClick={() => updateNodeData(id, { on: !data.on })}><i />{data.on ? '1' : '0'}</button>
      ) : type === 'led' ? <div className="bulb" /> : <><GateSymbol kind={type} /><b>{NAMES[type]}</b></>}
      {type !== 'led' && <Handle type="source" position={Position.Right} />}
    </div>
  );
}

export const nodeTypes = Object.fromEntries(Object.keys(NAMES).map(k => [k, GateNode]));

import { createContext, useContext } from 'react';
import { Handle, Position, useReactFlow, type Node, type NodeProps } from '@xyflow/react';
import type { Kind, Values } from './engine';

export type CircuitNode = Node<{ on?: boolean }, Kind>;
export const ValuesContext = createContext<{ values: Values; labels: Record<string, string> }>({ values: {}, labels: {} });
export const NAMES: Record<Kind, string> = { switch: 'Interruptor', and: 'AND', or: 'OR', not: 'NOT', nand: 'NAND', nor: 'NOR', xor: 'XOR', led: 'LED' };

function GateNode({ id, type, data }: NodeProps<CircuitNode>) {
  const { values, labels } = useContext(ValuesContext);
  const live = values[id];
  const { updateNodeData } = useReactFlow();
  const inputs = type === 'switch' ? [] : type === 'not' || type === 'led' ? ['a'] : ['a', 'b'];

  return (
    <div className={`gate ${type} ${live ? 'live' : ''}`}>
      {inputs.map((h, i) => (
        <Handle key={h} id={h} type="target" position={Position.Left}
          style={{ top: `${((i + 1) * 100) / (inputs.length + 1)}%` }} />
      ))}
      {labels[id] && <small>{labels[id]}</small>}
      {type === 'switch' ? (
        <button className="nodrag" aria-pressed={!!data.on} onClick={() => updateNodeData(id, { on: !data.on })}>
          {data.on ? '1' : '0'}
        </button>
      ) : <span>{NAMES[type]}</span>}
      {type !== 'led' && <Handle type="source" position={Position.Right} />}
    </div>
  );
}

export const nodeTypes = Object.fromEntries(Object.keys(NAMES).map(k => [k, GateNode]));

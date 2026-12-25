import { createContext, useContext, useEffect, type CSSProperties } from 'react';
import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, Handle, Position, useUpdateNodeInternals, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react';
import { across, LED_RATED, MOS, PINS, showValue, VALUES, valueOf, type Part, type PartKind, type Solution } from './analog';

export type PartNode = Node<{ value?: number; on?: boolean; rot?: number }, PartKind>;
export const PART_NAMES: Record<PartKind, string> = {
  source: 'Fuente', ground: 'Tierra', resistor: 'Resistencia', capacitor: 'Capacitor', led: 'LED', switch: 'Interruptor',
  voltmeter: 'Voltímetro', ammeter: 'Amperímetro', nmos: 'MOSFET N', pmos: 'MOSFET P',
};

interface Live {
  solution?: Solution; names: Record<string, string>; danger: Set<string>;
  /** Corriente de cada cable, por su id. */
  amps: Record<string, number | undefined>;
  /** Cables que muestran el voltaje de su nodo: uno por nodo. */
  tags: Set<string>;
  top: number; // voltaje más alto: da la escala del color
}
export const LiveContext = createContext<Live>({ names: {}, danger: new Set(), amps: {}, tags: new Set(), top: 1 });

/** El ámbar es más intenso cuanto mayor es el voltaje. */
export const heat = (volts: number, top: number) => `color-mix(in oklab, var(--live) ${Math.round(100 * Math.min(1, Math.abs(volts) / top))}%, var(--idle))`;
export const isMos = (k: PartKind) => k === 'nmos' || k === 'pmos';
/** Un MOSFET conduce cuando su compuerta supera el umbral. */
export const conducts = (p: Part, s: Solution) => (p.kind === 'nmos' ? 1 : -1) * (s.volts[`${p.id}.g`] - s.volts[`${p.id}.s`]) > MOS.vt;

/** Símbolo de una pieza, dibujado acostado: el primer pin queda a la izquierda (arriba en los MOSFET y la tierra). */
export function PartSymbol({ kind, on }: { kind: PartKind; on?: boolean }) {
  switch (kind) {
    case 'source': return <><path d="M0 24H32M52 24H84" /><path d="M32 6V42M39 15V33M45 6V42M52 15V33M18 5V15M13 10H23" /></>;
    case 'resistor': return <path d="M0 24H16L20 13L28 35L36 13L44 35L52 13L60 35L64 24H84" />;
    case 'capacitor': return <path d="M0 24H37M47 24H84M37 7V41M47 7V41" />;
    case 'led': return <><circle className="glow" cx="42" cy="24" r="21" /><path className="body" d="M31 11L53 24L31 37Z" /><path d="M0 24H31M53 24H84M53 11V37M56 9L63 2M58 2H63V7" /></>;
    case 'switch': return <><path d={on ? 'M0 24H84' : 'M0 24H22M62 24H84M22 24L56 5'} /><circle className="dot" cx="22" cy="24" r="4" /><circle className="dot" cx="62" cy="24" r="4" /></>;
    case 'voltmeter': case 'ammeter': return <><path d="M0 24H19M65 24H84M10 6V14M6 10H14" /><circle className="body" cx="42" cy="24" r="22.5" /></>;
    case 'ground': return <path d="M24 0V18M8 18H40M14 26H34M20 34H28" />;
    default: return <>
      <path d={`M46 0V22H31M46 84V62H31M22 24V60M0 42H${kind === 'pmos' ? 13 : 22}`} />
      <path className="channel" d="M31 17V67" strokeDasharray={on ? undefined : '10 9'} />
      <path d={kind === 'nmos' ? 'M36 57L42 62L36 67' : 'M42 17L36 22L42 27'} />
      {kind === 'pmos' && <circle className="body" cx="17.5" cy="42" r="4" />}
    </>;
  }
}
/** Ancho y alto de una pieza acostada. */
export const SIZE = (k: PartKind): [number, number] => (isMos(k) ? [64, 84] : k === 'ground' ? [48, 40] : [84, 48]);
export const PartIcon = ({ kind }: { kind: PartKind }) => {
  const [w, h] = SIZE(kind);
  return <svg viewBox={`-3 -3 ${w + 6} ${h + 6}`} className="sym"><PartSymbol kind={kind} />{kind.endsWith('meter') && <text x="42" y="30" textAnchor="middle">{kind === 'voltmeter' ? 'V' : 'A'}</text>}</svg>;
};

const SIDES = [Position.Left, Position.Top, Position.Right, Position.Bottom];
const MIDDLE = { left: '50%', top: '50%' };

function PartView({ id, type, data }: NodeProps<PartNode>) {
  const { solution, names, danger } = useContext(LiveContext);
  const refresh = useUpdateNodeInternals(), rot = isMos(type) || type === 'ground' ? 0 : data.rot ?? 0;
  useEffect(() => refresh(id), [rot]);
  const [w, h] = SIZE(type), part: Part = { id, kind: type, value: data.value, on: data.on };
  const known = solution && solution.volts[`${id}.${PINS[type][0]}`] !== undefined ? solution : undefined; // una pieza recién puesta aún no tiene solución
  const amps = known?.amps[id] ?? 0, on = isMos(type) ? !!known && conducts(part, known) : data.on, hurt = danger.has(id);
  const side = (pin: string, i: number): [Position, CSSProperties?] => isMos(type)
    ? pin === 'g' ? [Position.Left, { top: 42 }] : [i ? Position.Bottom : Position.Top, { left: 46 }]
    : type === 'ground' ? [Position.Top] : [SIDES[(rot + i * 2) % 4]];
  const reading = known && (type === 'voltmeter' ? showValue(across(known, part), 'V') : type === 'ammeter' ? showValue(amps, 'A') : '');
  const [number, unit] = reading ? reading.split(' ') : ['–', ''];
  return (
    <div className={`part ${type} ${rot % 2 ? 'tall' : ''} ${Math.abs(amps) > 1e-6 ? 'live' : ''} ${on ? 'on' : ''} ${hurt ? 'hurt' : ''}`} title={PART_NAMES[type]}
      style={{ width: rot % 2 ? h : w, height: rot % 2 ? w : h, '--glow': type === 'led' ? Math.min(1, Math.sqrt(Math.max(0, amps) / LED_RATED)) : undefined, '--led': type === 'led' && valueOf(part) > 2.5 ? '#6db1ff' : undefined } as CSSProperties}>
      <svg className="sym" width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ ...MIDDLE, transform: `translate(-50%, -50%) rotate(${rot * 90}deg)` }}><PartSymbol kind={type} on={on} /></svg>
      {type.endsWith('meter') && <span className="read" style={MIDDLE}>{number}<i>{unit}</i></span>}
      {type !== 'ground' && <b>{names[id]}{VALUES[type] && type !== 'led' && <i>{showValue(valueOf(part), VALUES[type].unit)}</i>}{hurt && <em>{type === 'led' ? 'Se quemaría' : type === 'source' ? 'Cortocircuito' : 'Muy caliente'}</em>}</b>}
      {PINS[type].map((pin, i) => { const [position, style] = side(pin, i); return <Handle key={pin} id={pin} type="source" position={position} style={style} />; })}
    </div>
  );
}
export const partTypes = Object.fromEntries(Object.keys(PART_NAMES).map(k => [k, PartView]));

/** Cable: su color dice el voltaje, y los puntos se mueven más rápido cuanta más corriente pasa. */
function WireView({ id, source, sourceHandleId, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, selected }: EdgeProps<Edge>) {
  const { solution, amps, tags, top } = useContext(LiveContext);
  const [path, x, y] = getSmoothStepPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, borderRadius: 7, offset: 18 });
  const volts = solution?.volts[`${source}.${sourceHandleId}`] ?? 0, i = amps[id] ?? 0, size = Math.abs(i);
  const pace = size < 2e-6 ? 0 : 2.6 / 1.7 ** Math.round(Math.log10(size / 2e-6) * 1.3); // en saltos: cambiar la duración reinicia la animación
  return <>
    <BaseEdge id={id} path={path} style={{ stroke: selected ? 'var(--accent)' : heat(volts, top) }} />
    {!!pace && <path className="flow" d={path} style={{ animationDuration: `${pace}s`, animationDirection: i < 0 ? 'reverse' : undefined }} />}
    {tags.has(id) && <EdgeLabelRenderer><span className="volt" style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)`, color: Math.abs(volts) > top / 20 ? 'var(--live)' : undefined }}>{showValue(volts, 'V')}</span></EdgeLabelRenderer>}
  </>;
}
export const wireTypes = { wire: WireView };

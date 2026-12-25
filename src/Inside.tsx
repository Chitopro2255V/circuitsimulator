import { useEffect, useRef, useState } from 'react';
import { settle, showValue } from './analog';
import { cmos } from './analogBoards';
import { conducts, PartSymbol } from './analogNodes';

type Wire = [d: string, pin: string];
/** Dibujo de cada compuerta. Cada cable toma su voltaje de un pin del circuito que resuelve el motor. */
const DRAWING: Record<'not' | 'nand', { size: [number, number]; out: number; ground: [number, number]; at: Record<string, [number, number, string]>; wires: Wire[] }> = {
  not: { size: [430, 366], out: 164, ground: [190, 320],
    at: { p1: [190, 48, 'A'], n1: [190, 200, 'A'] },
    wires: [['M150 24H230M190 24V48', 'f.p'], ['M190 132V200M190 164H330', 'n1.d'], ['M190 284V320', 'n1.s']] },
  nand: { size: [560, 440], out: 156, ground: [170, 396],
    at: { p1: [170, 48, 'A'], p2: [340, 48, 'B'], n1: [170, 184, 'A'], n2: [170, 292, 'B'] },
    wires: [['M130 24H380M170 24V48M340 24V48', 'f.p'], ['M170 132V184M340 132V156M170 156H460', 'n1.d'], ['M170 268V292', 'n1.s'], ['M170 376V396', 'n2.s']] },
};

const why = (kind: 'not' | 'nand', on: boolean[]) => kind === 'not'
  ? on[0] ? 'La entrada está en 5 V: N1 conduce y une la salida con tierra. P1 queda abierto. Por eso un 1 se convierte en 0.'
    : 'La entrada está en 0 V: P1 conduce y une la salida con los 5 V. N1 queda abierto. Por eso un 0 se convierte en 1.'
  : on[0] && on[1] ? 'Las dos entradas están en 5 V: N1 y N2 conducen y, como están en fila, unen la salida con tierra. P1 y P2 quedan abiertos. Es el único caso en que una NAND da 0.'
    : `${on[0] ? 'B está' : on[1] ? 'A está' : 'A y B están'} en 0 V: ${on[0] ? 'P2 conduce' : on[1] ? 'P1 conduce' : 'P1 y P2 conducen'} y une${on[0] || on[1] ? '' : 'n'} la salida con los 5 V. El camino a tierra está cortado porque N1 y N2 van en fila.`;

interface Props { kind: 'not' | 'nand'; name: string; start: boolean[]; onOpen: (on: boolean[]) => void; onClose: () => void }

/** Los transistores de una compuerta, con los voltajes que calcula el motor analógico. */
export function Inside({ kind, name, start, onOpen, onClose }: Props) {
  const [on, setOn] = useState(start), box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current!.showModal(); }, []);
  const { parts, links } = cmos(kind, on), s = settle(parts, links), { size: [w, h], out, ground, at, wires } = DRAWING[kind];
  const volts = s.volts['n1.d'], level = (v: number) => (v > 2.5 ? 'high' : 'low');
  return (
    <dialog className="inside" ref={box} onClose={onClose} onClick={e => { if (e.target === box.current) box.current.close(); }} aria-labelledby="inside-title">
      <div className="body">
        <div className="bar"><h2 id="inside-title">{name} por dentro</h2><button className="ctl" aria-label="Cerrar" onClick={() => box.current!.close()}>×</button></div>
        <p className="note">Una compuerta {kind.toUpperCase()} real son {kind === 'not' ? 'dos' : 'cuatro'} transistores que trabajan como interruptores. Cambia {on.length > 1 ? 'las entradas' : 'la entrada'} y mira cuáles conducen.</p>
        <div className="levers">{on.map((v, i) => <label key={i}>{on.length > 1 ? `Entrada ${'AB'[i]}` : 'Entrada A'}
          <button className="lever" aria-label={`Entrada ${'AB'[i]}`} aria-pressed={v} onClick={() => setOn(on.map((o, j) => (j === i ? !o : o)))}><i />{v ? '1' : '0'}</button></label>)}
          <span className={`result ${level(volts)}`}>Salida <strong>{volts > 2.5 ? 1 : 0}</strong><i>{showValue(volts, 'V')}</i></span></div>
        <svg className="sym die" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={why(kind, on)}>
          {wires.map(([d, pin]) => <path key={pin} className={`net ${level(s.volts[pin])}`} d={d} />)}
          <path className="net low" d={`M${ground[0] - 16} ${ground[1]}h32m-26 8h20m-14 8h8`} />
          {Object.entries(at).map(([id, [x, y, input]]) => {
            const live = conducts(parts.find(p => p.id === id)!, s), gate = s.volts[`${id}.g`];
            return <g key={id} className={`mos ${live ? 'on' : 'off'}`}>
              <g transform={`translate(${x - 46} ${y})`}><PartSymbol kind={id[0] === 'p' ? 'pmos' : 'nmos'} on={live} /></g>
              <text className={level(gate)} x={x - 54} y={y + 47} textAnchor="end">{input}</text>
              <text className="tag" x={x + 14} y={y + 39}>{id.toUpperCase()}</text><text className="state" x={x + 14} y={y + 56}>{live ? 'conduce' : 'abierto'}</text>
            </g>;
          })}
          <text className="high" x={kind === 'not' ? 238 : 388} y="29">5 V</text>
          <circle className={`pin ${level(volts)}`} cx={kind === 'not' ? 330 : 460} cy={out} r="6" />
          <text x={kind === 'not' ? 344 : 474} y={out - 4}>Salida</text><text className={level(volts)} x={kind === 'not' ? 344 : 474} y={out + 15}>{showValue(volts, 'V')}</text>
          <text className="low" x={ground[0] + 26} y={ground[1] + 12}>0 V</text>
        </svg>
        <p role="status">{why(kind, on)}</p>
        <button className="go" onClick={() => onOpen(on)}>Abrir en modo analógico</button>
      </div>
    </dialog>
  );
}

import { useEffect, useRef, useState } from 'react';
import { ViewportPortal } from '@xyflow/react';
import { readBits, refsOf, sizeOf, type Step } from './build';
import { isInput } from './engine';
import { GateSymbol, NAMES, pinLabels, type CircuitNode } from './nodes';
import type { Builder } from './useBuilder';

const IDEAS = ['Un sumador de 4 bits', 'Un contador de 2 bits', 'Un flip-flop D', 'Un comparador de 2 bits', 'Un latch SR', 'Un decodificador de 2 a 4', 'Un multiplexor de 2 a 1'];
const PLAY = 'M7 4L20 12L7 20Z', PAUSE = 'M6 4H10V20H6ZM14 4H18V20H14Z', BACK = 'M18 4L8 12L18 20ZM5 4H7V20H5Z', NEXT = 'M6 4L16 12L6 20ZM17 4H19V20H17Z';
const Icon = ({ d }: { d: string }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden><path d={d} /></svg>;
const full = (s: Step) => `${NAMES[s.kind]} ${s.id}`;
const box = (s?: Step) => ({ width: sizeOf(s).w, height: sizeOf(s).h });

/** Lo que se dibuja sobre el tablero: huellas por ocupar y el cabezal que coloca cada pieza. */
export function BuildOverlay({ builder: b, nodes }: { builder: Builder; nodes: CircuitNode[] }) {
  const spot = nodes.find(n => n.id === b.focus)?.position;
  return <>
    {b.waiting && !b.steps.length && <div className="scan" aria-hidden><i /></div>}
    <ViewportPortal>
      {b.phase === 'build' && b.steps.slice(b.placed).map(s => {
        const p = b.plan.at[s.id];
        return <div key={s.id} className="footprint" style={{ ...box(s), transform: `translate(${p.x}px, ${p.y}px)` }}><GateSymbol kind={s.kind} /></div>;
      })}
      {spot && <div className="head" style={{ ...box(b.steps.find(s => s.id === b.focus)), transform: `translate(${spot.x}px, ${spot.y}px)` }}><i key={b.focus} /></div>}
    </ViewportPortal>
  </>;
}

/** Cinta de componentes: cada hueco es un paso y sirve para moverse por la construcción. */
function Tape({ builder: b }: { builder: Builder }) {
  const strip = useRef<HTMLDivElement>(null);
  const current = b.phase === 'build' ? b.placed - 1 : b.phase === 'done' ? b.spot : -1;
  useEffect(() => {
    const el = strip.current, slot = el?.children[Math.max(0, current)] as HTMLElement | undefined;
    if (el && slot) el.scrollTo({ left: slot.offsetLeft - el.clientWidth / 2 + slot.offsetWidth / 2, behavior: 'smooth' });
  }, [current]);
  return (
    <div className="tape" ref={strip}>
      {b.steps.map((s, i) => (
        <button key={s.id} className={i === current ? 'now' : b.phase !== 'build' || i < b.placed ? 'used' : ''} disabled={b.phase === 'test'}
          aria-label={`Paso ${i + 1}: ${full(s)}`} aria-current={i === current ? 'step' : undefined} onClick={() => b.go(i + 1)}>
          <GateSymbol kind={s.kind} />
        </button>
      ))}
      {b.phase === 'build' && !b.complete && Array.from({ length: b.steps.length ? 3 : 14 }, (_, i) => <span key={i} style={{ animationDelay: `${i * 90}ms` }} />)}
    </div>
  );
}

function Seconds() {
  const [n, setN] = useState(0);
  useEffect(() => { const t = setInterval(() => setN(x => x + 1), 1000); return () => clearInterval(t); }, []);
  return <span className="count">{n} s</span>;
}

function StepCard({ step: s, steps, n, total }: { step: Step; steps: Step[]; n: number; total: string }) {
  // La salida de un chip se muestra con el nombre de su pin.
  const from = [...new Set(refsOf(s).map(r => {
    const chip = steps.find(x => x.id === r.source)?.chip;
    return chip ? `${r.source}.${pinLabels(chip)[chip.outputs[Number(r.out.slice(1))]]}` : r.source;
  }))].join(', ');
  return (
    <div className="step" key={s.id}>
      <div className="part"><GateSymbol kind={s.kind} /></div>
      <div>
        <h3>{full(s)}{s.stage && <em>{s.stage}</em>}</h3>
        <p>{s.why}</p>
      </div>
      <div className="count">{n}/{total}{from && <small>recibe {from}</small>}</div>
    </div>
  );
}

export function BuildDock({ builder: b, onBuild }: { builder: Builder; onBuild: (prompt: string) => void }) {
  const [prompt, setPrompt] = useState('');
  const submit = (text: string) => { setPrompt(text); onBuild(text); };
  const good = b.results.filter(r => r.ok).length, step = b.steps[b.phase === 'done' ? b.spot : b.placed - 1];

  const ins = b.steps.filter(isInput).map(s => s.id), outs = b.steps.filter(s => s.kind === 'led').map(s => s.id), clocked = b.steps.some(s => s.kind === 'dff');

  if (b.phase === 'idle') return (
    <section className="dock" aria-label="Construir con IA">
      <form onSubmit={e => { e.preventDefault(); if (prompt.trim().length > 2) submit(prompt.trim()); }}>
        <label htmlFor="idea">Descríbelo y míralo construirse</label>
        <div className="row">
          <input id="idea" value={prompt} maxLength={300} placeholder="Ej. un sumador de 4 bits" autoComplete="off" onChange={e => setPrompt(e.target.value)} />
          <button className="go" disabled={prompt.trim().length < 3}>Construir</button>
        </div>
      </form>
      {b.error && <p className="oops" role="alert">{b.error}</p>}
      <div className="ideas">{IDEAS.map(i => <button key={i} onClick={() => submit(i)}>{i}</button>)}</div>
    </section>
  );

  return (
    <section className="dock on" aria-label="Construir con IA">
      <div className="bar">
        <h2>{b.title || 'Diseñando tu circuito'}</h2>
        {b.phase === 'build' && <>
          {!!b.steps.length && <>
            <button className="ctl" aria-label="Paso anterior" disabled={b.placed < 2} onClick={() => b.go(b.placed - 1)}><Icon d={BACK} /></button>
            <button className="ctl" aria-label={b.playing ? 'Pausar' : 'Continuar'} onClick={b.toggle}><Icon d={b.playing ? PAUSE : PLAY} /></button>
            <button className="ctl" aria-label="Paso siguiente" disabled={b.placed >= b.steps.length} onClick={() => b.go(b.placed + 1)}><Icon d={NEXT} /></button>
            <button className="ctl" aria-label={`Velocidad ${b.speed}x`} onClick={() => b.setSpeed(b.speed === 4 ? 1 : b.speed * 2)}>{b.speed}×</button>
          </>}
          {b.complete && <button onClick={b.skip}>Ir al final</button>}
          <button onClick={b.restore}>Cancelar</button>
        </>}
        {b.phase === 'test' && <button onClick={b.skip}>Ir al resultado</button>}
        {b.phase === 'done' && <>
          {b.same && <button onClick={b.replay}>Repetir</button>}
          {b.canRestore && <button onClick={b.restore}>Volver a mi circuito</button>}
          <button className="go" onClick={() => { setPrompt(''); b.close(); }}>Construir otro</button>
        </>}
      </div>

      <Tape builder={b} />

      <div className="say" aria-live="polite">
        {b.phase === 'build' && (step ? <StepCard step={step} steps={b.steps} n={b.placed} total={b.complete ? String(b.steps.length) : '…'} />
          : <p>La IA está eligiendo las compuertas y cómo conectarlas. <Seconds /></p>)}
        {b.phase === 'done' && (step ? <StepCard step={step} steps={b.steps} n={b.spot + 1} total={String(b.steps.length)} /> : <p>{b.summary} Toca una pieza de la cinta para repasar su explicación.</p>)}
        {b.phase === 'test' && <p>{clocked ? 'Autoprueba: en cada caso el reloj sube una vez y el simulador compara el nuevo estado con el esperado.' : 'Autoprueba: el simulador mueve los interruptores y compara cada salida con la esperada.'}</p>}
      </div>

      {(b.phase === 'test' || b.phase === 'done') && !!b.results.length && (
        <div className="proof">
          {b.phase === 'done' && <strong className={good === b.results.length ? 'ok' : 'bad'}>{good} de {b.results.length} pruebas correctas</strong>}
          <ul>{b.results.map((r, i) => (
            <li key={i} className={b.phase === 'test' && i > b.test ? 'wait' : r.ok ? 'ok' : 'bad'} >{readBits(ins, r.in)}<i>→</i>{readBits(outs, r.got)}{!r.ok && <em>se esperaba {readBits(outs, r.out)}</em>}</li>
          ))}</ul>
          {b.phase === 'done' && good < b.results.length && <button onClick={() => onBuild(prompt)}>Pedir otro diseño</button>}
        </div>
      )}
      {b.phase === 'done' && b.source === 'ia' && !b.results.length && <p className="oops">La IA no incluyó pruebas: revisa tú mismo que el circuito haga lo que pediste.</p>}
    </section>
  );
}

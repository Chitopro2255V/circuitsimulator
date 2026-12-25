import { useEffect, useRef, useState } from 'react';
import { isInput, type Gate, type Values, type Wire } from './engine';
import { OFFLINE, readEvents } from './stream';
import type { NoteEvent, toVerilog } from './verilog';

const EXAMPLES = [
  ['Medio sumador', `// Suma dos bits
module medio_sumador(
  input  A,
  input  B,
  output S,  // suma
  output C   // acarreo
);
  assign S = A ^ B;
  assign C = A & B;
endmodule`],
  ['Sumador con módulos', `// Un módulo dentro de otro es un chip
module medio(input a, input b, output s, output c);
  assign s = a ^ b;
  assign c = a & b;
endmodule

module sumador_completo(
  input  A, B, Cin,
  output S, Cout
);
  wire suma, c1, c2;
  medio m1(.a(A), .b(B), .s(suma), .c(c1));
  medio m2(.a(suma), .b(Cin), .s(S), .c(c2));
  assign Cout = c1 | c2;
endmodule`],
  ['Multiplexor', `// Si Sel vale 1 deja pasar B; si vale 0, A
module multiplexor(
  input  A, B, Sel,
  output Y
);
  assign Y = Sel ? B : A;
endmodule`],
  ['Comparador de 2 bits', `// Enciende cuando los dos números son iguales
module iguales(
  input  [1:0] A,
  input  [1:0] B,
  output Igual
);
  assign Igual = ~(A[1] ^ B[1]) & ~(A[0] ^ B[0]);
endmodule`],
  ['Contador con reloj', `// Suma 1 en cada subida del reloj
module contador(
  input  clk,
  input  reset,
  output reg [1:0] Q
);
  always @(posedge clk) begin
    if (reset) Q <= 0;
    else       Q <= Q + 1;
  end
endmodule`],
];

const TOKEN = /(\/\/.*)|\b(module|endmodule|input|output|wire|reg|assign|always|posedge)\b|(\d+'b\d+)|([&|^~=?:<@]+)|([^\s\w]+)/g;
/** Colorea una línea. Solo reconoce lo que `toVerilog` escribe. */
function Colored({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    const kind = ['rem', 'key', 'num', 'op', 'dot'][m.slice(1).findIndex(Boolean)];
    out.push(text.slice(at, m.index), <span key={m.index} className={kind}>{m[0]}</span>);
    at = m.index + m[0].length;
  }
  return <>{out}{text.slice(at)}</>;
}

interface Notes { code: string; intro: string; by: Record<number, string>; busy: boolean; error: string }

interface Props {
  verilog: ReturnType<typeof toVerilog>;
  circuit: { gates: Gate[]; wires: Wire[] }; title?: string;
  values: Values;
  hot: string[]; onHot: (ids: string[]) => void;
  busy: boolean;
  /** Dibuja el código en el tablero, o devuelve por qué no se puede. */
  onDraw: (code: string) => string | undefined;
  onClose: () => void;
}

export function VerilogPanel({ verilog, circuit, title, values, hot, onHot, busy, onDraw, onClose }: Props) {
  const { lines, code } = verilog;
  const [copied, setCopied] = useState(false);
  const [draft, setDraft] = useState<string>();
  const [problem, setProblem] = useState('');
  const [notes, setNotes] = useState<Notes>();
  const request = useRef<AbortController>(null);
  const list = useRef<HTMLOListElement>(null), editor = useRef<HTMLTextAreaElement>(null);
  const ready = circuit.gates.some(isInput) && circuit.gates.some(g => g.kind === 'led');
  const fresh = notes?.code === code ? notes : undefined;

  // Si el circuito cambia, la explicación ya no le corresponde.
  useEffect(() => () => request.current?.abort(), [code]);

  // Muestra la línea de la pieza señalada en el tablero, sin mover el resto de la página.
  useEffect(() => {
    const box = list.current, el = box?.querySelector<HTMLElement>('.hot');
    if (!box || !el || box.matches(':hover, :focus-within')) return;
    const top = el.offsetTop, bottom = top + el.offsetHeight;
    if (top < box.scrollTop || bottom > box.scrollTop + box.clientHeight) box.scrollTo({ top: top - box.clientHeight / 2, behavior: 'smooth' });
  }, [hot.join(), code]);

  const copy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const explain = async () => {
    request.current?.abort();
    const control = request.current = new AbortController();
    const patch = (p: (n: Notes) => Partial<Notes>) => setNotes(n => (n && !control.signal.aborted ? { ...n, ...p(n) } : n));
    setNotes({ code, intro: '', by: {}, busy: true, error: '' });
    try {
      await readEvents<NoteEvent>('/api/verilog', { ...circuit, title }, control.signal, e => patch(n =>
        e.type === 'intro' ? { intro: e.text } : e.type === 'note' ? { by: { ...n.by, [e.n]: e.text } } : { busy: false, error: e.type === 'error' ? e.error : '' }));
    } catch { patch(() => ({ busy: false, error: OFFLINE })); }
  };
  const draw = () => {
    const error = onDraw(draft!);
    setProblem(error ?? '');
    if (!error) return setDraft(undefined);
    const line = Number(/^Línea (\d+)/.exec(error)?.[1]); // selecciona la línea del problema
    if (!line || !editor.current) return;
    const before = draft!.split('\n').slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
    editor.current.focus();
    editor.current.setSelectionRange(before, before + draft!.split('\n')[line - 1].length);
  };
  const edit = (text: string) => { setDraft(text); setProblem(''); };

  const top = (
    <div className="bar">
      <h2>{draft === undefined ? 'Verilog' : 'Escribe o pega Verilog'}</h2>
      {draft === undefined && <button onClick={copy} disabled={!lines.length}>{copied ? 'Copiado' : 'Copiar'}</button>}
      {draft === undefined && <button onClick={() => edit(ready ? code : EXAMPLES[0][1])} disabled={busy}>Editar o pegar</button>}
      <button className="ctl" aria-label="Cerrar Verilog" onClick={onClose}>×</button>
    </div>
  );

  if (draft !== undefined) return (
    <section className="verilog">
      {top}
      <textarea ref={editor} value={draft} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label="Código Verilog" aria-invalid={!!problem} onChange={e => edit(e.target.value)} />
      {problem && <p className="oops" role="alert">{problem}</p>}
      <div className="row">
        <button className="go" onClick={draw} disabled={!draft.trim() || busy}>Dibujar en el tablero</button>
        <button onClick={() => setDraft(undefined)}>Cancelar</button>
      </div>
      <h3>Ejemplos</h3>
      <div className="ideas">{EXAMPLES.map(([name, text]) => <button key={name} onClick={() => edit(text)}>{name}</button>)}</div>
      <p className="note">Se dibujan assign, sumas con +, módulos y bloques always @(posedge clk). Todavía no se admiten restas, comparaciones ni case.</p>
    </section>
  );

  return (
    <section className="verilog">
      {top}
      {busy ? <p className="note">El código se escribe a medida que cada pieza llega al tablero.</p> : !ready ? <p className="note">Coloca al menos una entrada (interruptor o reloj) y un LED. Aquí aparecerá tu circuito escrito en Verilog, el lenguaje con el que se diseñan los chips.</p>
        : <p className="note">{fresh?.intro || 'Tu circuito escrito como código. Señala una línea para ver su pieza en el tablero.'}</p>}
      <ol className="code" ref={list} onMouseLeave={() => onHot([])}>
        {lines.map((l, i) => {
          const value = l.net === undefined ? undefined : !!values[l.net], on = l.ids.some(id => hot.includes(id));
          return (
            <li key={i} className={`${on ? 'hot' : ''} ${l.ids.length ? 'link' : ''}`} tabIndex={l.ids.length ? 0 : undefined}
              onMouseEnter={() => onHot(l.ids)} onFocus={() => onHot(l.ids)} onBlur={() => onHot([])}>
              <code><Colored text={l.text} /></code>
              {value !== undefined && <span className={value ? 'bit one' : 'bit'} aria-label={`vale ${Number(value)}`}>{Number(value)}</span>}
              {fresh?.by[i + 1] && <p>{fresh.by[i + 1]}</p>}
            </li>
          );
        })}
      </ol>
      {ready && !(fresh && !fresh.busy && !fresh.error) && <button className="go" onClick={explain} disabled={busy || fresh?.busy}>{fresh?.busy ? 'Explicando…' : 'Explicar línea por línea'}</button>}
      {notes && !fresh && !busy && <p className="note">El código cambió. Pide la explicación otra vez para verla actualizada.</p>}
      {fresh?.error && <p className="oops" role="alert">{fresh.error}</p>}
    </section>
  );
}

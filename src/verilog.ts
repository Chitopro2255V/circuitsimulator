// Puente entre el tablero y Verilog. Todo es determinista: la IA solo explica el código, no lo escribe ni lo lee.
import { MAX_PARTS, wiresOf, type Step } from './build.js';
import { labelParts, type Chip, type Gate, type Wire } from './engine.js';

const KEYWORDS = new Set(('module endmodule input output inout wire reg logic assign always always_comb always_ff initial begin end if else case casez casex endcase default for while '
  + 'parameter localparam posedge negedge and or not nand nor xor xnor buf function endfunction task endtask generate endgenerate genvar integer signed supply0 supply1 tri').split(' '));

/** Reparte nombres sin repetirlos ni chocar con palabras reservadas (o con propiedades de Object, porque se usan como claves). */
function namer(taken = new Set<string>()) {
  return (wanted: string) => {
    const base = wanted.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\W+/g, '_').replace(/^(?=\d)/, '_').slice(0, 24) || 'x';
    let name = base;
    for (let n = 2; taken.has(name) || KEYWORDS.has(name) || name in {}; n++) name = `${base}_${n}`;
    taken.add(name);
    return name;
  };
}

// ---------- Del tablero a Verilog ----------

/** `ids`: piezas del tablero que describe la línea. `net`: la señal cuyo valor se puede mostrar al lado. */
export interface Line { text: string; ids: string[]; net?: string }
/** Mensajes de la explicación, uno por línea. `n` es el número de línea del código, desde 1. */
export type NoteEvent = { type: 'intro'; text: string } | { type: 'note'; n: number; text: string } | { type: 'done' } | { type: 'error'; error: string };
type Circuit = Pick<Chip, 'gates' | 'wires' | 'inputs' | 'outputs'>;
const EXPR: Partial<Record<Gate['kind'], (a: string, b: string) => string>> = {
  and: (a, b) => `${a} & ${b}`, or: (a, b) => `${a} | ${b}`, xor: (a, b) => `${a} ^ ${b}`, not: a => `~${a}`,
  nand: (a, b) => `~(${a} & ${b})`, nor: (a, b) => `~(${a} | ${b})`,
};

export function toVerilog(circuit: Circuit, title = 'circuito') {
  const useModule = namer(), known = new Map<string, string>(), lines: Line[] = [];
  const top = useModule(title);
  const add = (text: string, ids: string[] = [], net?: string) => lines.push({ text, ids, net });

  function write(c: Circuit, module: string, isTop: boolean) {
    const gates = new Map(c.gates.map(g => [g.id, g]));
    // Los submódulos van antes. Dos chips iguales comparten módulo.
    const moduleOf = new Map<string, string>();
    for (const g of c.gates) if (g.chip) {
      const key = JSON.stringify(g.chip);
      if (!known.has(key)) { known.set(key, useModule(g.chip.name)); write(g.chip, known.get(key)!, false); add(''); }
      moduleOf.set(g.id, known.get(key)!);
    }

    const use = namer(), nets = new Map<string, string>();
    const labels = labelParts([...c.inputs, ...c.outputs].map(id => gates.get(id)!));
    for (const id of [...c.inputs, ...c.outputs]) nets.set(id, use(labels[id]));
    const keyOf = (w: Wire) => (gates.get(w.source)?.chip ? `${w.source}:${w.sourceHandle}` : w.source);
    const into = (id: string, pin: string) => { const w = c.wires.find(w => w.target === id && w.targetHandle === pin); return w && keyOf(w); };

    // La compuerta que alimenta un LED escribe directamente en esa salida.
    const direct = new Map<string, string>();
    for (const id of c.outputs) {
      const from = into(id, 'a');
      if (from && !nets.has(from)) { nets.set(from, nets.get(id)!); direct.set(from, id); }
    }
    const wires: string[] = [], instances = new Map<string, string>();
    let count = 0;
    const auto = () => { for (;;) { const n = `w${++count}`, name = use(n); if (name === n) return name; } };
    const declare = (key: string, name: () => string) => { if (!nets.has(key)) { nets.set(key, name()); wires.push(nets.get(key)!); } };
    for (const g of c.gates) {
      if (g.chip) {
        const pins = pinNames(g.chip), name = use(g.name ?? `u${instances.size + 1}`);
        instances.set(g.id, name);
        g.chip.outputs.forEach((_, i) => declare(`${g.id}:o${i}`, () => use(`${name}_${pins.outputs[i]}`)));
      } else if (EXPR[g.kind]) declare(g.id, () => (g.name ? use(g.name) : auto()));
    }
    const read = (id: string, pin: string) => { const from = into(id, pin); return (from && nets.get(from)) ?? "1'b0"; }; // una entrada suelta vale 0

    add(`module ${module}(`);
    const ports = [...c.inputs.map(id => ['input ', id]), ...c.outputs.map(id => ['output', id])];
    ports.forEach(([dir, id], i) => add(`  ${dir} ${nets.get(id)}${i < ports.length - 1 ? ',' : ''}`, isTop ? [id] : [], isTop ? id : undefined));
    add(');');
    for (let i = 0; i < wires.length; i += 6) add(`  wire ${wires.slice(i, i + 6).join(', ')};`);

    // Orden de la señal: primero lo que cada pieza necesita. Los lazos se cortan solos.
    const seen = new Set<string>();
    const visit = (g: Gate) => {
      if (seen.has(g.id) || g.kind === 'switch') return;
      seen.add(g.id);
      for (const w of c.wires) if (w.target === g.id && gates.has(w.source)) visit(gates.get(w.source)!);
      const name = nets.get(g.id)!;
      if (g.chip) {
        const pins = pinNames(g.chip);
        const conns = [...pins.inputs.map((p, i) => `.${p}(${read(g.id, `i${i}`)})`), ...pins.outputs.map((p, i) => `.${p}(${nets.get(`${g.id}:o${i}`)})`)];
        add(`  ${moduleOf.get(g.id)} ${instances.get(g.id)}(${conns.join(', ')});`, isTop ? [g.id] : []);
      } else if (g.kind === 'led') {
        if (![...direct.values()].includes(g.id)) add(`  assign ${name} = ${read(g.id, 'a')};`, isTop ? [g.id] : [], isTop ? g.id : undefined);
      } else {
        const led = direct.get(g.id), label = g.name && g.name !== name ? ` ${g.name}` : '';
        add(`  assign ${name} = ${EXPR[g.kind]!(read(g.id, 'a'), read(g.id, 'b'))};  // ${g.kind.toUpperCase()}${label}`, isTop ? (led ? [g.id, led] : [g.id]) : [], isTop ? g.id : undefined);
      }
    };
    c.gates.forEach(visit);
    add('endmodule');
    return Object.fromEntries(c.gates.filter(g => EXPR[g.kind]).map(g => [g.id, nets.get(g.id)!]));
  }
  const nets = write(circuit, top, true);
  /** Nombre que recibe cada compuerta del tablero, para mostrarlo junto a ella. */
  return { lines, code: lines.map(l => l.text).join('\n'), nets };
}

function pinNames(chip: Chip) {
  const use = namer(), labels = labelParts([...chip.inputs, ...chip.outputs].map(id => chip.gates.find(g => g.id === id)!));
  const name = (id: string) => use(labels[id]);
  return { inputs: chip.inputs.map(name), outputs: chip.outputs.map(name) };
}

// ---------- De Verilog al tablero ----------

class Unsupported extends Error { constructor(message: string, line?: number) { super(line ? `Línea ${line}: ${message}` : message); } }

type Expr =
  | { t: 'id'; name: string; hi?: number; lo?: number; line: number }
  | { t: 'const'; value: number; width?: number }
  | { t: 'not'; a: Expr }
  | { t: 'bool'; a: Expr }
  | { t: 'bin'; op: Op; a: Expr; b: Expr }
  | { t: 'fold'; op: Op; a: Expr }
  | { t: 'cond'; c: Expr; a: Expr; b: Expr }
  | { t: 'cat'; parts: Expr[] };
type Op = 'and' | 'or' | 'xor';
interface Net { hi?: number; lo?: number; dir?: 'input' | 'output' }
interface Module {
  name: string; line: number; ports: string[]; nets: Map<string, Net>;
  assigns: { to: Expr; from: Expr; line: number }[];
  instances: { module: string; name: string; pins: { port?: string; value?: Expr }[]; line: number }[];
}

const TOKEN = /(\s+|\/\/[^\n]*|\/\*[^]*?\*\/|`[^\n]*)|([A-Za-z_][\w$]*|\d*\s*'[bdhoBDHO]\s*[\da-fA-FxzXZ_]+|\d+|~&|~\||~\^|\^~|&&|\|\||[=!]==?|<<<?|>>>?|<=|>=|[^])/y;
const PROCEDURAL = 'los bloques always, initial y las señales reg describen pasos o memoria con reloj. Aquí solo se dibuja lógica con assign.';
const NO_ARITHMETIC = 'el tablero no tiene una pieza que sume, reste o compare. Escribe esa operación con ^, & y |.';
const WHY: Record<string, string> = {
  ...Object.fromEntries(['always', 'always_comb', 'always_ff', 'initial', 'reg', 'logic', 'posedge', 'negedge', 'case', 'if', 'begin'].map(k => [k, PROCEDURAL])),
  ...Object.fromEntries(['+', '-', '*', '/', '%', '==', '!=', '===', '!==', '<', '>', '<=', '>=', '<<', '>>', '<<<', '>>>'].map(k => [k, NO_ARITHMETIC])),
  parameter: 'los parámetros todavía no se pueden dibujar.', '#': 'los retardos y parámetros (#) no se pueden dibujar.', inout: 'los puertos inout no se pueden dibujar.',
};
const PRIMITIVES: Record<string, [Op | '', boolean]> = { and: ['and', false], or: ['or', false], xor: ['xor', false], nand: ['and', true], nor: ['or', true], xnor: ['xor', true], buf: ['', false], not: ['', true] };

function parse(code: string) {
  const tokens: { text: string; line: number }[] = [];
  let line = 1;
  TOKEN.lastIndex = 0;
  for (let m; TOKEN.lastIndex < code.length && (m = TOKEN.exec(code));) {
    if (m[2]) tokens.push({ text: m[2], line });
    line += m[0].split('\n').length - 1;
  }
  let at = 0;
  const peek = () => tokens[at]?.text ?? '', here = () => tokens[Math.min(at, tokens.length - 1)]?.line ?? 1;
  const stop = (expected: string): never => {
    const t = peek();
    throw new Unsupported(Object.hasOwn(WHY, t) ? WHY[t] : t ? `esperaba ${expected} y encontré "${t}".` : `el código termina antes de tiempo; falta ${expected}.`, here());
  };
  const eat = (text: string) => peek() === text && !!++at;
  const need = (text: string) => { if (!eat(text)) stop(`"${text}"`); };
  const isName = () => /^[A-Za-z_]/.test(peek()) && !KEYWORDS.has(peek());
  const name = (what: string) => { if (!isName()) stop(what); return tokens[at++].text; };
  const number = () => { if (!/^\d+$/.test(peek())) stop('un número'); return Number(tokens[at++].text); };
  const list = (item: () => void, end: string) => { if (eat(end)) return; do item(); while (eat(',')); need(end); };
  const range = (): Net => {
    if (!eat('[')) return {};
    const hi = number(); need(':'); const lo = number(); need(']');
    if (hi < lo || hi - lo > 15) throw new Unsupported('los rangos deben ir del bit mayor al menor, como [3:0], con un máximo de 16 bits.', here());
    return { hi, lo };
  };

  const LEVELS: Record<string, Op | 'xnor'>[] = [{ '||': 'or' }, { '&&': 'and' }, { '|': 'or' }, { '^': 'xor', '~^': 'xnor', '^~': 'xnor' }, { '&': 'and' }];
  const expr = (): Expr => {
    const c = binary(0);
    if (!eat('?')) return c;
    const a = expr(); need(':');
    return { t: 'cond', c, a, b: expr() };
  };
  const binary = (level: number): Expr => {
    if (level === LEVELS.length) return unary();
    let a = binary(level + 1);
    while (Object.hasOwn(LEVELS[level], peek())) {
      const op = LEVELS[level][tokens[at++].text], b = binary(level + 1);
      const wrap = (x: Expr): Expr => (level < 2 ? { t: 'bool', a: x } : x);
      a = { t: 'bin', op: op === 'xnor' ? 'xor' : op, a: wrap(a), b: wrap(b) };
      if (op === 'xnor') a = { t: 'not', a };
    }
    return a;
  };
  const FOLDS: Record<string, [Op, boolean]> = { '&': ['and', false], '|': ['or', false], '^': ['xor', false], '~&': ['and', true], '~|': ['or', true], '~^': ['xor', true], '^~': ['xor', true] };
  const unary = (): Expr => {
    if (eat('~')) return { t: 'not', a: unary() };
    if (eat('!')) return { t: 'not', a: { t: 'bool', a: unary() } };
    if (Object.hasOwn(FOLDS, peek())) {
      const [op, negated] = FOLDS[tokens[at++].text], fold: Expr = { t: 'fold', op, a: unary() };
      return negated ? { t: 'not', a: fold } : fold;
    }
    if (eat('(')) { const e = expr(); need(')'); return e; }
    if (eat('{')) { const parts: Expr[] = []; list(() => parts.push(expr()), '}'); return { t: 'cat', parts }; }
    if (/^\d/.test(peek()) || peek()[0] === "'") return constant();
    return signal();
  };
  const constant = (): Expr => {
    const text = peek().replace(/[\s_]/g, ''), [, size, base, digits] = /^(\d*)'([bdho])(.+)$/i.exec(text) ?? [, '', 'd', text];
    const value = parseInt(digits!, { b: 2, d: 10, h: 16, o: 8 }[base!.toLowerCase()]);
    if (/[xz]/i.test(digits!) || !Number.isFinite(value)) throw new Unsupported(`el valor ${text} no se puede dibujar: usa 0 o 1.`, here());
    at++;
    return { t: 'const', value, width: size ? Number(size) : undefined };
  };
  const signal = (): Expr => {
    const at0 = here(), id: Expr = { t: 'id', name: name('una señal'), line: at0 };
    if (eat('[')) { id.hi = id.lo = number(); if (eat(':')) id.lo = number(); need(']'); }
    return id;
  };

  const modules = new Map<string, Module>();
  while (at < tokens.length) {
    const start = here();
    need('module');
    const m: Module = { name: name('el nombre del módulo'), line: start, ports: [], nets: new Map(), assigns: [], instances: [] };
    if (modules.has(m.name)) throw new Unsupported(`el módulo ${m.name} está repetido.`, start);
    const declare = (id: string, net: Net) => {
      const old = m.nets.get(id);
      if (old && (old.dir || !m.ports.includes(id)) && net.dir) throw new Unsupported(`${id} está declarada dos veces.`, here());
      if (old && !net.dir && !old.dir) throw new Unsupported(`${id} está declarada dos veces.`, here());
      m.nets.set(id, { ...old, ...net });
    };
    const direction = () => (peek() === 'input' || peek() === 'output' ? tokens[at++].text as 'input' | 'output' : undefined);
    if (peek() === '#') stop('los puertos');
    if (eat('(')) {
      let net: Net = {};
      list(() => {
        const dir = direction();
        if (dir) { eat('wire'); net = { dir, ...range() }; }
        const id = name('un puerto como "input A"');
        m.ports.push(id);
        if (net.dir) declare(id, net);
      }, ')');
    }
    need(';');
    while (!eat('endmodule')) {
      const line = here(), dir = direction();
      if (dir || eat('wire')) {
        if (dir) eat('wire');
        const net: Net = { ...(dir && { dir }), ...range() };
        do {
          const id = name('un nombre');
          if (dir && !m.ports.includes(id)) throw new Unsupported(`${id} no aparece entre los puertos del módulo.`, line);
          declare(id, net);
          if (!dir && eat('=')) m.assigns.push({ to: { t: 'id', name: id, line }, from: expr(), line });
        } while (eat(','));
        need(';');
      } else if (eat('assign')) {
        do { const l = here(), to = unary(); need('='); m.assigns.push({ to, from: expr(), line: l }); } while (eat(','));
        need(';');
      } else if (Object.hasOwn(PRIMITIVES, peek())) {
        const [op, negated] = PRIMITIVES[tokens[at++].text];
        do {
          if (isName()) at++;
          need('(');
          const args: Expr[] = [];
          list(() => args.push(expr()), ')');
          if (args.length < (op ? 3 : 2) || (!op && args.length > 2)) throw new Unsupported('a esta compuerta le faltan o le sobran conexiones: primero va la salida y después las entradas.', line);
          let from = args.slice(1).reduce((a, b): Expr => ({ t: 'bin', op: op as Op, a, b }));
          if (negated) from = { t: 'not', a: from };
          m.assigns.push({ to: args[0], from, line });
        } while (eat(','));
        need(';');
      } else if (isName()) {
        const module = tokens[at++].text;
        do {
          const inst: Module['instances'][number] = { module, name: name('el nombre de la copia del módulo'), pins: [], line };
          need('(');
          list(() => {
            if (!eat('.')) { inst.pins.push({ value: expr() }); return; }
            const port = name('un puerto');
            need('(');
            const value = peek() === ')' ? undefined : expr();
            need(')');
            inst.pins.push({ port, value });
          }, ')');
          m.instances.push(inst);
        } while (eat(','));
        need(';');
      } else stop('assign, wire, un módulo o endmodule');
    }
    for (const p of m.ports) if (!m.nets.get(p)?.dir) throw new Unsupported(`falta indicar si ${p} es input u output.`, start);
    modules.set(m.name, m);
  }
  if (!modules.size) throw new Unsupported('escribe al menos un módulo: empieza con "module" y termina con "endmodule".');
  return modules;
}

const weight = (c: Chip): number => c.gates.reduce((n, g) => n + (g.chip ? weight(g.chip) : 1), 0);

/** Convierte un módulo en pasos. Cada módulo que usa dentro se vuelve un chip. */
function elaborate(m: Module, modules: Map<string, Module>, chips: Map<string, Chip | null>) {
  const steps: Step[] = [], use = namer();
  let line = m.line, extra = 0;
  const fail = (text: string, at = line): never => { throw new Unsupported(text, at); };
  const bitsOf = (id: string, at = line): string[] => {
    const net = m.nets.get(id) ?? fail(`la señal ${id} no está declarada. Agrégala a los puertos o con "wire ${id};".`, at);
    return net.hi === undefined ? [id] : Array.from({ length: net.hi - net.lo! + 1 }, (_, i) => `${id}[${net.lo! + i}]`);
  };
  const names = new Map<string, string>();
  const nameOf = (bit: string) => { if (!names.has(bit)) names.set(bit, use(bit.replace(/\[(\d+)\]/, '$1'))); return names.get(bit)!; };

  for (const inst of m.instances) for (const p of inst.pins) // una señal sin declarar en una conexión es un cable implícito
    if (p.value?.t === 'id' && !m.nets.has(p.value.name)) m.nets.set(p.value.name, {});
  const portBits = (dir: Net['dir']) => m.ports.filter(p => m.nets.get(p)!.dir === dir).flatMap(p => bitsOf(p));
  const inputs = portBits('input'), outputs = portBits('output');
  if (!inputs.length || !outputs.length) fail(`el módulo ${m.name} necesita al menos una entrada y una salida.`);
  // Primero los puertos y luego los cables: las compuertas sin nombre (g1, g2…) usan lo que quede libre.
  for (const bit of [...inputs, ...outputs, ...[...m.nets.keys()].flatMap(n => bitsOf(n))]) nameOf(bit);

  const push = (s: Omit<Step, 'stage' | 'a' | 'b'> & { a?: string; b?: string }) => {
    if (steps.length >= MAX_PARTS) throw new Unsupported(`el módulo ${m.name} pasa de ${MAX_PARTS} piezas. Divídelo en módulos más pequeños: cada uno será un chip.`);
    steps.push({ a: '', b: '', stage: '', ...s });
    return s.id;
  };
  for (const bit of inputs) push({ id: nameOf(bit), kind: 'switch', why: `Es una entrada (input) del módulo ${m.name}. En el tablero la controlas con un interruptor.` });

  const width = (e: Expr): number | undefined => {
    if (e.t === 'id') {
      const bits = bitsOf(e.name, e.line);
      if (e.hi === undefined) return bits.length;
      const net = m.nets.get(e.name)!;
      if (net.hi === undefined || e.hi > net.hi || e.lo! < net.lo! || e.hi < e.lo!) fail(`${e.name} no tiene ese bit.`, e.line);
      return e.hi - e.lo! + 1;
    }
    if (e.t === 'const') return e.width;
    if (e.t === 'bool' || e.t === 'fold') { width(e.a); return 1; }
    if (e.t === 'not') return width(e.a);
    if (e.t === 'cat') return e.parts.reduce((n, p) => n + (width(p) ?? fail('dentro de { } cada número necesita su tamaño, como 1\'b0.')), 0);
    if (e.t === 'cond' && (width(e.c) ?? 1) !== 1) fail('la condición antes de ? debe ser de un solo bit.');
    const a = width(e.a), b = width(e.b);
    if (a && b && a !== b) fail(`se combinan señales de ${a} y ${b} bits. Deben tener el mismo tamaño.`);
    return a ?? b;
  };
  const selected = (e: Expr & { t: 'id' }) => {
    const net = m.nets.get(e.name), bits = bitsOf(e.name, e.line);
    return e.hi === undefined ? bits : bits.slice(e.lo! - net!.lo!, e.hi - net!.lo! + 1);
  };
  const target = (e: Expr): string[] => {
    if (e.t === 'cat') return [...e.parts].reverse().flatMap(target);
    if (e.t !== 'id') return fail('a la izquierda de = va el nombre de una señal.');
    width(e);
    return selected(e);
  };

  const drivers = new Map<string, { line: number; run: (id: () => string) => string }>();
  const drive = (bit: string, run: (id: () => string) => string) => {
    if (inputs.includes(bit)) fail(`${bit} es una entrada: su valor viene de fuera y no se le puede asignar otro.`);
    if (drivers.has(bit)) fail(`${bit} recibe valor dos veces: también en la línea ${drivers.get(bit)!.line}.`);
    drivers.set(bit, { line, run });
  };
  const done = new Map(inputs.map(bit => [bit, nameOf(bit)])), pending = new Map<string, string>(), looped = new Set<string>();
  const fresh = () => { for (;;) { const n = `g${++extra}`, name = use(n); if (name === n) return n; } };
  const resolve = (bit: string): string => {
    if (done.has(bit)) return done.get(bit)!;
    // La compuerta final de un cable lleva su nombre. La de una salida no: ese nombre es del LED.
    const reserve = () => { if (!pending.has(bit)) pending.set(bit, outputs.includes(bit) ? fresh() : nameOf(bit)); return pending.get(bit)!; };
    if (active.has(bit)) { looped.add(bit); return reserve(); }
    const driver = drivers.get(bit) ?? fail(`${bit} se usa, pero nada le da un valor. Falta un "assign ${bit} = …;".`);
    const back = line;
    active.add(bit);
    line = driver.line;
    const ref = driver.run(reserve);
    if (looped.has(bit) && !steps.some(s => s.id === pending.get(bit))) fail(`${bit} depende de sí misma sin pasar por una compuerta.`);
    line = back;
    active.delete(bit);
    done.set(bit, ref);
    return ref;
  };
  const active = new Set<string>(), copies = new Map<string, Chip>();

  const say = (ref: string) => (ref ? ref.replace(/:o(\d+)$/, (_, n) => `.${pinNames(copies.get(ref.split(':')[0])!).outputs[n]}`) : 'un 0 fijo');
  const gate = (kind: 'and' | 'or' | 'xor' | 'nand' | 'nor' | 'not', id: () => string, a: string, b = '') => {
    const both = `${say(a)} y ${say(b)}`;
    const why = {
      and: () => `El operador & es una compuerta AND: vale 1 solo cuando ${both} valen 1.`,
      or: () => `El operador | es una compuerta OR: vale 1 cuando ${say(a)} o ${say(b)} vale 1.`,
      xor: () => `El operador ^ es una compuerta XOR: vale 1 cuando ${both} son distintos.`,
      nand: () => `~( & ) es un AND negado, o sea una NAND: vale 0 solo cuando ${both} valen 1.`,
      nor: () => `~( | ) es un OR negado, o sea una NOR: vale 1 solo cuando ${both} valen 0.`,
      not: () => `El operador ~ es una compuerta NOT: invierte ${say(a)}.`,
    }[kind]();
    return push({ id: id(), kind, a, b, why });
  };
  let one = '';
  const inverse = new Map<string, string>();
  const evaluate = (e: Expr, i: number, id = fresh): string => {
    switch (e.t) {
      case 'id': return resolve(selected(e)[i]);
      case 'const': // un pin suelto vale 0, y un NOT con la entrada suelta vale 1
        if (!((e.value >> i) & 1)) return '';
        return one ||= push({ id: fresh(), kind: 'not', why: 'Un NOT sin nada conectado recibe 0 y entrega un 1 fijo.' });
      case 'not': {
        if (e.a.t === 'bin' && e.a.op !== 'xor') { const a = evaluate(e.a.a, i), b = evaluate(e.a.b, i); return gate(e.a.op === 'and' ? 'nand' : 'nor', id, a, b); }
        const a = evaluate(e.a, i);
        return gate('not', id, a);
      }
      case 'bin': { const a = evaluate(e.a, i), b = evaluate(e.b, i); return gate(e.op, id, a, b); }
      case 'bool': return (width(e.a) ?? 1) > 1 ? evaluate({ t: 'fold', op: 'or', a: e.a }, 0, id) : evaluate(e.a, 0, id);
      case 'fold': {
        const n = width(e.a) ?? 1;
        let ref = evaluate(e.a, 0, n === 1 ? id : fresh);
        for (let k = 1; k < n; k++) { const b = evaluate(e.a, k); ref = gate(e.op, k === n - 1 ? id : fresh, ref, b); }
        return ref;
      }
      case 'cond': {
        const c = evaluate(e.c, 0), yes = gate('and', fresh, c, evaluate(e.a, i));
        if (!inverse.has(c)) inverse.set(c, gate('not', fresh, c));
        const no = gate('and', fresh, inverse.get(c)!, evaluate(e.b, i));
        return gate('or', id, yes, no);
      }
      case 'cat': {
        let k = i;
        for (const p of [...e.parts].reverse()) { const n = width(p)!; if (k < n) return evaluate(p, k, id); k -= n; }
        return '';
      }
    }
  };

  const places: (() => void)[] = [];
  for (const inst of m.instances) {
    line = inst.line;
    const child = modules.get(inst.module) ?? fail(`el módulo ${inst.module} no está en el código. Pégalo también.`);
    if (inst.pins.some(p => p.port) && inst.pins.some(p => !p.port)) fail('usa todas las conexiones con nombre (.A(x)) o todas por orden, sin mezclarlas.');
    const chip = chipOf(child, modules, chips, line), id = use(inst.name), pins: string[] = [];
    copies.set(id, chip);
    if (!inst.pins[0]?.port && inst.pins.length > child.ports.length) fail(`${inst.module} tiene ${child.ports.length} puertos y aquí hay ${inst.pins.length} conexiones.`);
    for (const p of inst.pins) if (p.port && !child.ports.includes(p.port)) fail(`${inst.module} no tiene un puerto llamado ${p.port}.`);
    const owned: [string, string][] = [];
    const sources: { value: Expr; bit: number; pin: number }[] = [];
    let ins = 0, outs = 0;
    child.ports.forEach((port, n) => {
      const net = child.nets.get(port)!, size = net.hi === undefined ? 1 : net.hi - net.lo! + 1;
      const value = (inst.pins[0]?.port ? inst.pins.find(p => p.port === port) : inst.pins[n])?.value;
      if (value) { const w = width(value); if (w && w !== size) fail(`${port} es de ${size} bits y se conecta a una señal de ${w}.`); }
      if (net.dir === 'input') {
        for (let bit = 0; bit < size; bit++) { pins.push(''); if (value) sources.push({ value, bit, pin: ins + bit }); }
        ins += size;
      } else {
        const first = outs;
        if (value) target(value).forEach((bit, k) => { const ref = `${id}:o${first + k}`; owned.push([bit, ref]); drive(bit, () => { place(); return ref; }); });
        outs += size;
      }
    });
    const at = line;
    let placed = false;
    const place = () => {
      if (placed) return;
      placed = true;
      const back = line;
      line = at;
      // Sus salidas ya tienen nombre: así un lazo que pasa por el chip no se queda esperando.
      for (const [bit, ref] of owned) done.set(bit, ref);
      for (const s of sources) pins[s.pin] = evaluate(s.value, s.bit);
      push({ id, kind: 'chip', chip, pins, why: `Coloca una copia del módulo ${inst.module} y la llama ${inst.name}. Entre paréntesis va qué señal se conecta a cada pin.` });
      line = back;
    };
    places.push(place);
  }
  for (const a of m.assigns) {
    line = a.line;
    const to = target(a.to), w = width(a.from);
    if (w && w !== to.length) fail(`a la izquierda hay ${to.length} ${to.length === 1 ? 'bit' : 'bits'} y a la derecha ${w}. Deben ser iguales.`);
    to.forEach((bit, i) => drive(bit, id => evaluate(a.from, i, id)));
  }
  for (const bit of [...drivers.keys()]) resolve(bit);
  places.forEach(place => place());
  for (const bit of outputs) {
    line = drivers.get(bit)?.line ?? m.line;
    const a = resolve(bit);
    push({ id: nameOf(bit), kind: 'led', a, why: `Es una salida (output) del módulo ${m.name}. El LED muestra el valor de ${say(a)}.` });
  }
  if (steps.reduce((n, s) => n + (s.chip ? weight(s.chip) : 1), 0) > 600) throw new Unsupported(`el módulo ${m.name} suma más de 600 piezas contando sus chips. Es demasiado para simularlo aquí.`);
  return { steps, inputs: inputs.map(nameOf), outputs: outputs.map(nameOf) };
}

function chipOf(m: Module, modules: Map<string, Module>, chips: Map<string, Chip | null>, line: number): Chip {
  if (chips.get(m.name) === null) throw new Unsupported(`el módulo ${m.name} se usa a sí mismo.`, line);
  if (!chips.has(m.name)) {
    chips.set(m.name, null);
    const { steps, inputs, outputs } = elaborate(m, modules, chips);
    chips.set(m.name, { name: m.name, inputs, outputs, gates: steps.map(s => ({ id: s.id, kind: s.kind, name: s.id, ...(s.chip && { chip: s.chip }) })), wires: wiresOf(steps) });
  }
  return chips.get(m.name)!;
}

/** Lee Verilog combinacional. Si algo no se puede dibujar, `error` dice qué y en qué línea. */
export function fromVerilog(code: string): { title: string; steps: Step[]; error?: undefined } | { error: string } {
  try {
    if (code.length > 20000) throw new Unsupported('el código es demasiado largo para el tablero.');
    const modules = parse(code);
    const used = new Set([...modules.values()].flatMap(m => m.instances.map(i => i.module)));
    const top = [...modules.values()].filter(m => !used.has(m.name)).at(-1); // el principal es el que nadie usa
    if (!top) throw new Unsupported('los módulos se usan entre sí en círculo.');
    return { title: top.name, steps: elaborate(top, modules, new Map()).steps };
  } catch (e) {
    return { error: e instanceof Unsupported ? e.message[0].toUpperCase() + e.message.slice(1) : 'No pude leer este código. Prueba con una versión más sencilla.' };
  }
}

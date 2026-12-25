// Motor analógico: análisis nodal modificado (MNA). Lógica pura, sin interfaz.

export type PartKind = 'source' | 'resistor' | 'capacitor' | 'led' | 'switch' | 'ground' | 'voltmeter' | 'ammeter' | 'nmos' | 'pmos';
/** `value` está en unidades básicas: V, Ω, F y, en un LED, su voltaje de encendido. */
export interface Part { id: string; kind: PartKind; value?: number; on?: boolean }
/** Un cable une dos pines. Aquí no tiene dirección: `source` y `target` son solo sus extremos. */
export interface Link { source: string; sourceHandle?: string | null; target: string; targetHandle?: string | null }

/** Pines de cada pieza. La corriente de una pieza se mide del primero al segundo, por dentro. */
export const PINS: Record<PartKind, string[]> = {
  source: ['p', 'n'], resistor: ['a', 'b'], capacitor: ['a', 'b'], led: ['a', 'k'], switch: ['a', 'b'], ground: ['g'],
  voltmeter: ['p', 'n'], ammeter: ['p', 'n'], nmos: ['d', 's', 'g'], pmos: ['s', 'd', 'g'],
};
/** Valor inicial y límites razonables de cada pieza que tiene uno. */
export const VALUES: Partial<Record<PartKind, { usual: number; min: number; max: number; unit: string }>> = {
  source: { usual: 5, min: 0, max: 100, unit: 'V' }, resistor: { usual: 1000, min: 1, max: 1e8, unit: 'Ω' },
  capacitor: { usual: 1e-4, min: 1e-12, max: 1, unit: 'F' }, led: { usual: 2, min: 1.5, max: 3.5, unit: 'V' },
};
export const valueOf = (p: Part) => p.value ?? VALUES[p.kind]?.usual ?? 0;
export const LED_RATED = .02, LED_MAX = .03, SHORT = 5, RESISTOR_WATTS = .25;

const INNER = .01;       // resistencia interna de la fuente y de un interruptor cerrado
const LEAK = 1e-12;      // fuga de cada nodo a tierra: un pin suelto no deja el sistema sin solución
const NVT = .05;         // pendiente del diodo del LED
export const MOS = { vt: 1, k: 2e-3, slope: .02 }; // MOSFET de nivel 1: enciende al pasar de 1 V; `slope` es la modulación del canal

const key = (id: string, pin?: string | null) => `${id}.${pin}`;

export interface Net {
  parts: Part[]; links: Link[];
  /** Nodo de cada pin; -1 es la referencia (0 V). */
  node: Map<string, number>;
  nodes: number; branches: string[]; grounded: boolean;
}

/** Une los pines conectados por cables en nodos. Sin tierra, la referencia es el negativo de la primera fuente. */
export function compile(parts: Part[], links: Link[]): Net {
  const parent = new Map<string, string>();
  for (const p of parts) for (const pin of PINS[p.kind]) parent.set(key(p.id, pin), key(p.id, pin));
  const root = (k: string): string => { let r = k; while (parent.get(r) !== r) r = parent.get(r)!; return r; };
  const known = links.filter(l => parent.has(key(l.source, l.sourceHandle)) && parent.has(key(l.target, l.targetHandle)));
  for (const l of known) parent.set(root(key(l.source, l.sourceHandle)), root(key(l.target, l.targetHandle)));
  const grounds = parts.filter(p => p.kind === 'ground'), first = parts.find(p => p.kind === 'source') ?? parts[0];
  const zero = new Set(grounds.length ? grounds.map(g => root(key(g.id, 'g'))) : first ? [root(key(first.id, PINS[first.kind].at(first.kind === 'source' ? 1 : 0)))] : []);
  const index = new Map<string, number>(), node = new Map<string, number>();
  for (const k of parent.keys()) {
    const r = root(k);
    if (!zero.has(r) && !index.has(r)) index.set(r, index.size);
    node.set(k, zero.has(r) ? -1 : index.get(r)!);
  }
  return { parts, links: known, node, nodes: index.size, grounded: !!grounds.length,
    branches: parts.filter(p => p.kind === 'source' || p.kind === 'ammeter').map(p => p.id) };
}

/** Lo que el circuito recuerda entre un instante y el siguiente. */
export interface State { t: number; caps: Record<string, number>; x?: number[] }
export interface Solution {
  /** Voltaje de cada pin, con clave `pieza.pin`. */
  volts: Record<string, number>;
  /** Corriente que atraviesa cada pieza, del primer pin al segundo. */
  amps: Record<string, number>;
  ok: boolean; state: State;
}

/** Eliminación gaussiana con pivoteo. Modifica `m` y `b`. */
function linear(m: Float64Array[], b: Float64Array): number[] | null {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[best][c])) best = r;
    if (Math.abs(m[best][c]) < 1e-18) return null;
    if (best !== c) { [m[c], m[best]] = [m[best], m[c]]; [b[c], b[best]] = [b[best], b[c]]; }
    for (let r = c + 1; r < n; r++) {
      const f = m[r][c] / m[c][c];
      if (!f) continue;
      for (let k = c; k < n; k++) m[r][k] -= f * m[c][k];
      b[r] -= f * b[c];
    }
  }
  const x = Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= m[r][k] * x[k];
    x[r] = s / m[r][r];
  }
  return x;
}

/** Corriente de un LED y su pendiente: un diodo que deja pasar 20 mA a su voltaje de encendido. */
function diode(v: number, on: number) {
  const i0 = LED_RATED / (Math.exp(on / NVT) - 1), e = Math.exp(Math.min(v / NVT, 200));
  return { i: i0 * (e - 1), g: i0 * e / NVT, critical: NVT * Math.log(NVT / (Math.SQRT2 * i0)) };
}
/** Corriente de drenaje a fuente de un MOSFET de canal N y sus pendientes. Funciona también con el canal al revés. */
function channel(vgs: number, vds: number): { i: number; gm: number; gds: number } {
  if (vds < 0) { const r = channel(vgs - vds, -vds); return { i: -r.i, gm: -r.gm, gds: r.gm + r.gds }; }
  const over = vgs - MOS.vt;
  if (over <= 0) return { i: 0, gm: 0, gds: 0 };
  const [i, gm, gds] = vds < over ? [over * vds - vds * vds / 2, vds, over - vds] : [over * over / 2, over, 0], f = MOS.k * (1 + MOS.slope * vds);
  return { i: i * f, gm: gm * f, gds: gds * f + i * MOS.k * MOS.slope };
}

/**
 * Resuelve un instante. Con `dt`, los capacitores avanzan ese tiempo (Euler implícito, que no oscila con
 * cambios bruscos). Sin `dt`, da el estado final, con los capacitores ya sin corriente.
 */
export function solve(net: Net, state: State, dt?: number): Solution {
  const n = net.nodes, size = n + net.branches.length, branch = new Map(net.branches.map((id, i) => [id, n + i]));
  const bent = net.parts.some(p => p.kind === 'led' || p.kind === 'nmos' || p.kind === 'pmos');
  const at = (x: number[], p: Part, pin: string) => { const i = net.node.get(key(p.id, pin))!; return i < 0 ? 0 : x[i]; };

  /** Método de Newton: aproxima cada pieza curva por una recta y repite hasta que nada cambia. `gain` atenúa las fuentes. */
  const newton = (start: number[], gain: number) => {
    let x = start;
    const near = new Map<string, number[]>(); // punto en que se aproxima cada pieza curva
    for (let round = 0; round < 150; round++) {
      const m = Array.from({ length: size }, () => new Float64Array(size)), b = new Float64Array(size);
      const put = (r: number, c: number, v: number) => { if (r >= 0 && c >= 0) m[r][c] += v; };
      const conduct = (a: number, c: number, g: number) => { put(a, a, g); put(c, c, g); put(a, c, -g); put(c, a, -g); };
      const push = (from: number, to: number, i: number) => { if (from >= 0) b[from] -= i; if (to >= 0) b[to] += i; };
      let steady = true;
      for (let i = 0; i < n; i++) m[i][i] += LEAK;
      for (const p of net.parts) {
        const [a, c, gate] = PINS[p.kind].map(pin => net.node.get(key(p.id, pin))!), [pa, pc, pg] = PINS[p.kind];
        if (p.kind === 'resistor') conduct(a, c, 1 / valueOf(p));
        else if (p.kind === 'switch') conduct(a, c, p.on ? 1 / INNER : LEAK);
        else if (p.kind === 'capacitor' && dt) { const g = valueOf(p) / dt; conduct(a, c, g); push(a, c, -g * (state.caps[p.id] ?? 0)); }
        else if (p.kind === 'source' || p.kind === 'ammeter') {
          const r = branch.get(p.id)!;
          put(a, r, 1); put(c, r, -1); put(r, a, 1); put(r, c, -1);
          m[r][r] -= p.kind === 'source' ? INNER : 1e-6;
          if (p.kind === 'source') b[r] = valueOf(p) * gain;
        } else if (p.kind === 'led') {
          const v = at(x, p, pa) - at(x, p, pc), last = near.get(p.id)?.[0] ?? Math.min(v, valueOf(p)), { critical } = diode(0, valueOf(p));
          // La exponencial crece muy rápido: se avanza por logaritmo para no desbordarla.
          const to = v > critical && Math.abs(v - last) > 2 * NVT ? (last > 0 ? last + NVT * Math.log1p(Math.max((v - last) / NVT, -.99)) : critical) : v;
          if (Math.abs(to - v) > 1e-9) steady = false;
          near.set(p.id, [to]);
          const { i, g } = diode(to, valueOf(p));
          conduct(a, c, g + LEAK); push(a, c, i - g * to);
        } else if (p.kind === 'nmos' || p.kind === 'pmos') {
          // Un PMOS es un NMOS con todos los signos al revés.
          const sign = p.kind === 'nmos' ? 1 : -1, d = p.kind === 'nmos' ? a : c, s = p.kind === 'nmos' ? c : a;
          const vs = at(x, p, 's'), want = [sign * (at(x, p, pg) - vs), sign * (at(x, p, 'd') - vs)], last = near.get(p.id) ?? want;
          const [vgs, vds] = want.map((v, k) => last[k] + Math.max(-1, Math.min(1, v - last[k])));
          if (Math.abs(vgs - want[0]) + Math.abs(vds - want[1]) > 1e-9) steady = false;
          near.set(p.id, [vgs, vds]);
          const { i, gm, gds } = channel(vgs, vds);
          conduct(d, s, gds + 1e-9);
          put(d, gate, gm); put(d, s, -gm); put(s, gate, -gm); put(s, s, gm);
          push(d, s, sign * (i - gm * vgs - gds * vds));
        }
      }
      const next = linear(m, b);
      if (!next || next.some(v => !Number.isFinite(v))) return null;
      const moved = next.some((v, i) => Math.abs(v - (x[i] ?? 0)) > 1e-9 + 1e-7 * Math.abs(v));
      x = next;
      if (!bent || (steady && !moved)) return x;
    }
    return null;
  };

  const zeros = Array<number>(size).fill(0), guess = state.x?.length === size ? state.x : zeros;
  let x = newton(guess, 1);
  if (!x) { // un circuito difícil: se encienden las fuentes poco a poco
    x = zeros;
    for (let k = 1; k <= 20 && x; k++) x = newton(x, k / 20);
  }
  const good = x ?? guess, volts: Record<string, number> = {}, amps: Record<string, number> = {}, caps: Record<string, number> = {};
  for (const [k, i] of net.node) volts[k] = i < 0 ? 0 : good[i];
  for (const p of net.parts) {
    const [a, c] = PINS[p.kind], v = c ? volts[key(p.id, a)] - volts[key(p.id, c)] : 0;
    if (p.kind === 'capacitor') caps[p.id] = v;
    amps[p.id] = p.kind === 'resistor' ? v / valueOf(p) : p.kind === 'switch' ? (p.on ? v / INNER : 0)
      : p.kind === 'capacitor' ? (dt ? valueOf(p) * (v - (state.caps[p.id] ?? 0)) / dt : 0)
      : p.kind === 'led' ? diode(v, valueOf(p)).i
      : branch.has(p.id) ? good[branch.get(p.id)!]
      : p.kind === 'nmos' ? channel(volts[key(p.id, 'g')] - volts[key(p.id, 's')], v).i
      : p.kind === 'pmos' ? channel(volts[key(p.id, 's')] - volts[key(p.id, 'g')], v).i : 0;
  }
  return { volts, amps, ok: !!x, state: { t: state.t + (dt ?? 0), caps, x: good } };
}

/** Avanza `time` segundos en `steps` pasos iguales. */
export function advance(net: Net, state: State, time: number, steps: number): Solution {
  let s = solve(net, state, time / steps);
  for (let i = 1; i < steps; i++) s = solve(net, s.state, time / steps);
  return s;
}
export const REST: State = { t: 0, caps: {} };
/** Estado final, cuando los capacitores ya se cargaron. */
export const settle = (parts: Part[], links: Link[]) => solve(compile(parts, links), REST);
/** Voltaje entre los dos primeros pines de una pieza. */
export const across = (s: Solution, p: Part) => { const [a, b] = PINS[p.kind]; return b ? s.volts[key(p.id, a)] - s.volts[key(p.id, b)] : 0; };

/**
 * Corriente de cada cable, de `source` a `target`. Un nodo no dice cómo se reparte entre sus cables, pero si
 * forman un árbol, cada extremo suelto fija el suyo. En un lazo de cables no hay respuesta única: queda sin valor.
 */
export function wireAmps(net: Net, s: Solution): (number | undefined)[] {
  const left = new Map<string, number>(), touch = new Map<string, number[]>();
  for (const p of net.parts) PINS[p.kind].forEach((pin, i) => left.set(key(p.id, pin), i === 0 ? -s.amps[p.id] : i === 1 ? s.amps[p.id] : 0));
  const ends = net.links.map(l => [key(l.source, l.sourceHandle), key(l.target, l.targetHandle)]);
  ends.forEach((e, i) => e.forEach(k => touch.set(k, [...touch.get(k) ?? [], i])));
  const out: (number | undefined)[] = net.links.map(() => undefined);
  const grounds = new Set(net.parts.filter(p => p.kind === 'ground').map(p => key(p.id, 'g')));
  const queue = [...touch.keys()].filter(k => touch.get(k)!.length === 1 && !grounds.has(k)); // la tierra recibe lo que sobre
  while (queue.length) {
    const k = queue.pop()!, open = touch.get(k)!.filter(i => out[i] === undefined);
    if (open.length !== 1) continue;
    const i = open[0], [a, b] = ends[i], other = a === k ? b : a, flow = left.get(k)!;
    out[i] = a === k ? flow : -flow;
    left.set(other, left.get(other)! + flow);
    if (!grounds.has(other) && touch.get(other)!.filter(j => out[j] === undefined).length === 1) queue.push(other);
  }
  return out;
}

const PREFIX: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, μ: 1e-6, m: 1e-3, '': 1, k: 1e3, K: 1e3, M: 1e6 };
/** Lee "4.7k", "220 Ω", "100 µF" o "9V". Devuelve `undefined` si no es un número con unidad. */
export function readValue(text: string): number | undefined {
  const m = /^\s*(\d+(?:[.,]\d+)?|[.,]\d+)\s*([pnuµμmkKM]?)\s*(?:Ω|Ω|ohms?|ohmios?|F|V|A)?\s*$/i.exec(text);
  return m && m[2] in PREFIX ? Number(m[1].replace(',', '.')) * PREFIX[m[2]] : undefined;
}
/** Escribe un valor con tres cifras y su prefijo: 0.0047 A pasa a ser "4.7 mA". */
export function showValue(value: number, unit: string, digits = 3): string {
  const size = Math.abs(value);
  if (size < ({ F: 1e-12, V: 1e-4 }[unit] ?? 1e-7)) return `0 ${unit}`;
  const [mark, scale] = ([['M', 1e6], ['k', 1e3], ['', 1], ['m', 1e-3], ['µ', 1e-6], ['n', 1e-9], ['p', 1e-12]] as const)
    .find(([, s]) => size >= s * .9995) ?? ['p', 1e-12];
  return `${Number((value / scale).toPrecision(digits))} ${mark}${unit}`;
}

const PREFIXES: Record<PartKind, string> = { source: 'F', resistor: 'R', capacitor: 'C', led: 'LED', switch: 'S', ground: '', voltmeter: 'V', ammeter: 'A', nmos: 'N', pmos: 'P' };
/** Nombres cortos en el orden en que se colocaron: R1, R2, LED1… */
export function nameParts(parts: Part[]): Record<string, string> {
  const count: Partial<Record<PartKind, number>> = {};
  return Object.fromEntries(parts.map(p => [p.id, p.kind === 'ground' ? 'Tierra' : PREFIXES[p.kind] + (count[p.kind] = (count[p.kind] ?? 0) + 1)]));
}

/** Lo que dañaría una pieza real. */
export function hazards(parts: Part[], s: Solution): { id: string; text: string }[] {
  const names = nameParts(parts);
  return parts.flatMap(p => {
    const i = s.amps[p.id], name = names[p.id], say = (text: string) => [{ id: p.id, text }];
    if (p.kind === 'led' && i > LED_MAX) return say(`${name} se quemaría: le pasan ${showValue(i, 'A')} y soporta unos 20 mA. Ponle una resistencia más grande en serie.`);
    if (p.kind === 'source' && -i > SHORT) return say(`${name} está en cortocircuito: la corriente vuelve sin pasar por una resistencia.`);
    if (p.kind === 'resistor' && i * i * valueOf(p) > RESISTOR_WATTS) return say(`${name} se calentaría demasiado: disipa ${showValue(i * i * valueOf(p), 'W')} y una común soporta 0.25 W.`);
    return [];
  });
}

/** Revisa un circuito que llega de fuera (del navegador al servidor o de un enlace compartido). */
export function validAnalog(parts: Part[], links: Link[]): boolean {
  if (!Array.isArray(parts) || !Array.isArray(links) || !parts.length || parts.length > 40 || links.length > 100) return false;
  const pins = new Set<string>();
  for (const p of parts) {
    if (typeof p?.id !== 'string' || !Object.hasOwn(PINS, p.kind) || pins.has(key(p.id, PINS[p.kind][0]))) return false;
    const range = VALUES[p.kind];
    if (p.value !== undefined && !(range && typeof p.value === 'number' && p.value >= range.min && p.value <= range.max)) return false;
    for (const pin of PINS[p.kind]) pins.add(key(p.id, pin));
  }
  return links.every(l => l && pins.has(key(l.source, l.sourceHandle)) && pins.has(key(l.target, l.targetHandle)));
}

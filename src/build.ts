// Construcción guiada por la IA: lógica pura que comparten el servidor y el navegador.
import { isClocked, isInput, play, type Chip, type Gate, type Wire } from './engine.js';

export const PART_KINDS = ['switch', 'and', 'or', 'not', 'nand', 'nor', 'xor', 'led', 'clock', 'dff'] as const;
export type PartKind = typeof PART_KINDS[number];
/**
 * Un paso coloca una pieza y conecta sus entradas `a` y `b` (vacías si no las usa). En un flip-flop son D y el reloj.
 * Un chip, que solo llega desde Verilog, usa `pins`. La salida n de un chip se escribe `id:on`.
 */
export interface Step { id: string; kind: PartKind | 'chip'; a: string; b: string; stage: string; why: string; chip?: Chip; pins?: string[] }
/** Bits en el orden en que se declararon las entradas (interruptores y relojes) y los LEDs. */
export interface Test { in: string; out: string }
export interface Point { x: number; y: number }
/** Mensajes que el servidor envía, uno por línea. */
export type BuildEvent =
  | { type: 'plan'; title: string; summary: string }
  | { type: 'step'; step: Step }
  | { type: 'done'; tests: Test[] }
  | { type: 'error'; error: string };

export const MAX_PARTS = 40; // el mismo límite que acepta el tutor
const ID = /^[A-Za-z][A-Za-z0-9]{0,5}$/;
export const pinsOf = (kind: PartKind) => (isInput({ kind }) ? [] : kind === 'not' || kind === 'led' ? ['a'] : ['a', 'b']) as ('a' | 'b')[];

/** Entradas conectadas de una pieza. */
export const refsOf = (s: Step) => (s.kind === 'chip' ? s.pins!.map((ref, i) => ({ pin: `i${i}`, ref })) : pinsOf(s.kind).map(pin => ({ pin: pin as string, ref: s[pin] })))
  .filter(r => r.ref).map(r => ({ ...r, source: r.ref.split(':')[0], out: r.ref.split(':')[1] }));

/** Revisa un paso por sí solo. Las referencias se comprueban al final: un latch apunta a piezas que aún no existen. */
export function validStep(s: Step, earlier: Step[]) {
  return earlier.length < MAX_PARTS && PART_KINDS.includes(s?.kind as PartKind) && ID.test(s.id)
    && !earlier.some(e => e.id === s.id) && pinsOf(s.kind as PartKind).every(p => ID.test(s[p]));
}

/** Comprueba el circuito completo: todo conectado, con entradas y salidas. */
export function validCircuit(steps: Step[]) {
  const sources = new Set(steps.filter(s => s.kind !== 'led').map(s => s.id));
  return steps.some(isInput) && steps.some(s => s.kind === 'led') && (steps.some(s => s.kind === 'clock') || !steps.some(s => s.kind === 'dff'))
    && steps.every(s => pinsOf(s.kind as PartKind).every(p => sources.has(s[p])));
}

/** Cables cuyos dos extremos ya están colocados. */
export function wiresOf(steps: Step[]): (Wire & { targetHandle: string })[] {
  const placed = new Set(steps.map(s => s.id));
  return steps.flatMap(s => refsOf(s).filter(r => placed.has(r.source)).map(r => ({ source: r.source, ...(r.out && { sourceHandle: r.out }), target: s.id, targetHandle: r.pin })));
}

export const toGates = (steps: Step[]) => steps.map((s): Gate => ({ id: s.id, kind: s.kind, chip: s.chip }));
/** Niveles que recorre una prueba. Con flip-flops, un 1 en el reloj es un pulso: primero los datos con el reloj en 0 y luego la subida. */
export function framesOf(steps: Step[], bits: string) {
  const inputs = steps.filter(isInput), low = inputs.map((s, i) => (s.kind === 'clock' ? '0' : bits[i])).join('');
  return isClocked(toGates(steps)) && low !== bits ? [low, bits] : [bits];
}
/** Corre los casos en orden sobre el motor real, conservando la memoria entre uno y otro. */
export function runTests(steps: Step[], tests: Test[]) {
  const ids = (is: (s: Step) => boolean) => steps.filter(is).map(s => s.id), frames = tests.map(t => framesOf(steps, t.in));
  const seen = play(toGates(steps), wiresOf(steps), ids(isInput), ids(s => s.kind === 'led'), frames.flat());
  let at = -1;
  return tests.map((t, i) => {
    const { out: got, stable } = seen[at += frames[i].length];
    return { ...t, got, ok: stable && got === t.out };
  });
}

/** Agrupa los bits por nombre para poder leerlos: A0, A1, B0, B1 con 1001 pasa a ser "A=01 B=10". */
export function readBits(ids: string[], bits: string) {
  const buses = new Map<string, [number, string][]>();
  ids.forEach((id, i) => {
    const [, name, n] = /^([A-Za-z]+)(\d+)$/.exec(id) ?? [, id, '0'];
    buses.set(name!, [...buses.get(name!) ?? [], [Number(n), bits[i]]]);
  });
  return [...buses].map(([name, b]) => {
    const label = b.length > 1 ? name : ids.find(id => id === name || id.replace(/\d+$/, '') === name);
    return `${label}=${b.sort((x, y) => y[0] - x[0]).map(x => x[1]).join('')}`;
  }).join(' ');
}

/**
 * Lee el JSON del modelo mientras llega. Devuelve el encabezado y cada paso
 * en cuanto su objeto se cierra, sin esperar a que termine la respuesta.
 */
export function stepReader<T = Step>() {
  let text = '', at = -1, start = -1, depth = 0, quoted = false, closed = false;
  return {
    get text() { return text; },
    push(chunk: string) {
      text += chunk;
      let head: Record<string, string> | undefined;
      const steps: T[] = [];
      if (at < 0) {
        const m = /,\s*"steps"\s*:\s*\[/.exec(text); // dentro de un texto las comillas irían escapadas
        if (!m) return { head, steps };
        head = JSON.parse(text.slice(0, m.index) + '}');
        at = m.index + m[0].length;
      }
      for (; at < text.length && !closed; at++) {
        const c = text[at];
        if (quoted) {
          if (c === '\\') { if (at + 1 === text.length) break; at++; }
          else if (c === '"') quoted = false;
        } else if (c === '"') quoted = true;
        else if (c === '{') { if (!depth++) start = at; }
        else if (c === '}') { if (!--depth) steps.push(JSON.parse(text.slice(start, at + 1))); }
        else if (c === ']' && !depth) closed = true;
      }
      return { head, steps };
    },
  };
}

// ---------- Distribución en el tablero ----------

export const PART = { w: 86, h: 60 };
const GAP = 94, LANE = 24;
/** El tamaño se calcula, no se mide: la distribución ocurre antes de dibujar. */
export const chipSize = (c: Chip) => ({ w: Math.max(110, c.name.length * 9 + 92), h: Math.max(c.inputs.length, c.outputs.length) * 24 + 20 });
export const sizeOf = (s?: Step) => (s?.chip ? chipSize(s.chip) : PART);
const mean = (ns: number[]) => ns.reduce((a, b) => a + b, 0) / ns.length;

/** Coloca cada elemento lo más cerca posible de donde quiere estar, sin encimarse ni cambiar el orden. */
function spread(wanted: number[], gaps: number[]) {
  const offset = gaps.reduce<number[]>((o, g) => [...o, o[o.length - 1] + g], [0]);
  const blocks: { sum: number; n: number }[] = [];
  wanted.forEach((w, i) => {
    blocks.push({ sum: w - offset[i], n: 1 });
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1], prev = blocks[blocks.length - 2];
      if (prev.sum / prev.n <= last.sum / last.n) break;
      blocks.splice(-2, 2, { sum: prev.sum + last.sum, n: prev.n + last.n });
    }
  });
  return blocks.flatMap(b => Array<number>(b.n).fill(b.sum / b.n)).map((v, i) => v + offset[i]);
}

/**
 * Ordena el circuito por columnas (de entradas a salidas). Un cable que salta
 * columnas reserva un carril en cada una, para no pasar por encima de otra pieza.
 * Devuelve la esquina de cada pieza y, en `lanes`, los carriles de cada cable.
 */
export function layout(steps: Step[]) {
  const rank = new Map<string, number>();
  const gates = steps.filter(s => s.kind !== 'led');
  for (const s of gates) rank.set(s.id, isInput(s) ? 0 : 1 + Math.max(0, ...refsOf(s).map(r => rank.get(r.source) ?? 0)));
  const last = Math.max(0, ...rank.values()) + 1;
  for (const s of steps) if (s.kind === 'led') rank.set(s.id, last);

  const columns: string[][] = Array.from({ length: last + 1 }, () => []);
  for (const s of steps) columns[rank.get(s.id)!].push(s.id);
  const before = new Map<string, string[]>(), after = new Map<string, string[]>();
  const link = (from: string, to: string) => {
    if (before.get(to)?.includes(from)) return;
    before.set(to, [...before.get(to) ?? [], from]);
    after.set(from, [...after.get(from) ?? [], to]);
  };
  const lanes: Record<string, string[]> = {};
  for (const { source, sourceHandle, target, targetHandle } of wiresOf(steps)) {
    const from = rank.get(source)!, to = rank.get(target)!, path: string[] = [];
    for (let r = from + 1; r < to; r++) {
      const lane = `${source}:${sourceHandle ?? ''}@${r}`; // los cables de una misma señal comparten carril
      if (!columns[r].includes(lane)) columns[r].push(lane);
      path.push(lane);
    }
    if (from < to) [source, ...path, target].reduce((a, b) => { link(a, b); return b; });
    lanes[`${source}-${target}-${targetHandle}`] = path;
  }

  // Orden dentro de cada columna: el promedio de sus vecinos reduce los cruces.
  // Entradas y salidas conservan el orden en que se declararon.
  const sweep = (r: number, near: Map<string, string[]>, side: string[]) => {
    const score = new Map(columns[r].map((id, i) => {
      const n = near.get(id);
      return [id, n ? mean(n.map(x => side.indexOf(x))) / Math.max(1, side.length - 1) : i / Math.max(1, columns[r].length - 1)];
    }));
    columns[r].sort((a, b) => score.get(a)! - score.get(b)!);
  };
  for (let i = 0; i < 6; i++) {
    for (let r = 1; r < last; r++) sweep(r, before, columns[r - 1]);
    for (let r = last - 1; r > 0; r--) sweep(r, after, columns[r + 1]);
  }

  const part = new Map(steps.map(s => [s.id, sizeOf(s)]));
  const size = (id: string) => (part.has(id) ? part.get(id)!.h + 30 : LANE);
  const y = new Map(columns.flatMap(c => c.map((id, i) => [id, (i - (c.length - 1) / 2) * 90] as const)));
  for (let i = 0; i < 25; i++) for (const r of i % 2 ? [...columns.keys()].reverse() : columns.keys()) {
    const column = columns[r];
    const wanted = column.map(id => {
      // Los carriles y las salidas siguen a su origen: así los cables largos quedan rectos.
      const near = r && (id.includes('@') || r === last) ? before.get(id) ?? [] : [...before.get(id) ?? [], ...after.get(id) ?? []];
      return near.length ? mean(near.map(n => y.get(n)!)) : y.get(id)!;
    });
    spread(wanted, column.slice(1).map((id, j) => (size(column[j]) + size(id)) / 2)).forEach((v, j) => y.set(column[j], v));
  }
  const at: Record<string, Point & { w: number }> = {};
  let x = 0;
  for (const c of columns) { // `w` es el ancho de la columna: los carriles la cruzan completa
    const w = Math.max(PART.w, ...c.map(id => part.get(id)?.w ?? 0));
    for (const id of c) {
      const p = part.get(id);
      at[id] = { x: Math.round(x + (p ? (w - p.w) / 2 : 0)), y: Math.round(y.get(id)! - (p ? p.h / 2 : 0)), w };
    }
    x += w + GAP;
  }
  return { at, lanes };
}

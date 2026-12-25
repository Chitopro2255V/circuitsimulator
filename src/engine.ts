// Motor de simulación: lógica pura, sin React.
export type Kind = 'switch' | 'and' | 'or' | 'not' | 'nand' | 'nor' | 'xor' | 'led' | 'chip';
export interface Chip { name: string; gates: Gate[]; wires: Wire[]; inputs: string[]; outputs: string[] }
export interface Gate { id: string; kind: Kind; on?: boolean; chip?: Chip; name?: string }
export interface Wire { source: string; sourceHandle?: string | null; target: string; targetHandle?: string | null }
export type Values = Record<string, boolean>;

const LOGIC: Record<Kind, (inputs: boolean[], on: boolean) => boolean> = {
  switch: (_, on) => on,
  and: ([a, b]) => a && b,
  or: ([a, b]) => a || b,
  not: ([a]) => !a,
  nand: ([a, b]) => !(a && b),
  nor: ([a, b]) => !(a || b),
  xor: ([a, b]) => a !== b,
  led: ([a]) => a,
  chip: () => false, // nunca se evalúa: flatten() lo reemplaza
};

/**
 * Reemplaza cada chip por sus compuertas internas (recursivo). Las entradas y
 * salidas del chip quedan como buffers, con ids `chip/idInterno`.
 */
export function flatten(gates: Gate[], wires: Wire[]): { gates: Gate[]; wires: Wire[] } {
  const chips = new Map(gates.flatMap(g => g.chip ? [[g.id, g.chip] as const] : []));
  const flat: Gate[] = [], links: Wire[] = [];
  for (const g of gates) {
    if (!g.chip) { flat.push(g); continue; }
    const inner = flatten(g.chip.gates, g.chip.wires);
    const path = (id: string) => `${g.id}/${id}`;
    flat.push(...inner.gates.map((x): Gate => ({ ...x, id: path(x.id), kind: g.chip!.inputs.includes(x.id) ? 'led' : x.kind })));
    links.push(...inner.wires.map(w => ({ source: path(w.source), target: path(w.target), targetHandle: w.targetHandle })));
  }
  // Los pines se llaman i0, i1… (entradas) y o0, o1… (salidas).
  const pin = (id: string, list: string[], handle?: string | null) => `${id}/${list[Number(handle?.slice(1))]}`;
  for (const w of wires) {
    const from = chips.get(w.source), to = chips.get(w.target);
    links.push({
      source: from ? pin(w.source, from.outputs, w.sourceHandle) : w.source,
      target: to ? pin(w.target, to.inputs, w.targetHandle) : w.target,
      targetHandle: to ? 'a' : w.targetHandle,
    });
  }
  return { gates: flat, wires: links };
}

/**
 * Propaga señales hasta que nada cambie. `previous` permite circuitos con
 * memoria (latches). `stable: false` indica que el circuito oscila.
 */
export function evaluate(gates: Gate[], wires: Wire[], previous: Values = {}) {
  const flat = flatten(gates, wires);
  const values: Values = {};
  const done = (stable: boolean) => {
    for (const g of gates) g.chip?.outputs.forEach((out, i) => { values[`${g.id}:o${i}`] = values[`${g.id}/${out}`]; });
    return { values, stable };
  };
  for (const g of flat.gates) values[g.id] = previous[g.id] ?? false;

  for (let pass = 0; pass <= flat.gates.length + 1; pass++) {
    let changed = false;
    for (const g of flat.gates) {
      const read = (handle: string) => {
        const w = flat.wires.find(w => w.target === g.id && w.targetHandle === handle);
        return w ? values[w.source] ?? false : false; // entrada suelta = 0
      };
      const next = LOGIC[g.kind]([read('a'), read('b')], g.on ?? false);
      if (next !== values[g.id]) { values[g.id] = next; changed = true; }
    }
    if (!changed) return done(true);
  }
  return done(false);
}

/** Prueba todas las combinaciones. `inputs` y `outputs` son ids en orden. */
export function truthTable(gates: Gate[], wires: Wire[], inputs: string[], outputs: string[]) {
  return Array.from({ length: 2 ** inputs.length }, (_, n) => {
    const bits = inputs.map((_, i) => Boolean((n >> (inputs.length - 1 - i)) & 1));
    const { values } = evaluate(gates.map(g => {
      const i = inputs.indexOf(g.id);
      return i < 0 ? g : { ...g, on: bits[i] };
    }), wires);
    return { in: bits, out: outputs.map(id => values[id]) };
  });
}

/** Etiquetas de entradas (A, B…) y salidas (Q1, Q2…) en orden. Respeta los nombres propios y no los repite. */
export function labelParts(parts: Gate[]): Record<string, string> {
  const ends = parts.filter(p => p.kind === 'switch' || p.kind === 'led');
  const taken = new Set(ends.map(p => p.name));
  const count = { switch: 0, led: 0 };
  return Object.fromEntries(ends.map(p => {
    let label = p.name;
    while (!label) {
      const n = count[p.kind as 'switch' | 'led']++;
      const next = p.kind === 'led' ? `Q${n + 1}` : n < 26 ? String.fromCharCode(65 + n) : `E${n + 1}`;
      if (!taken.has(next)) label = next;
    }
    return [p.id, label];
  }));
}

// Motor de simulación: lógica pura, sin React.
export type Kind = 'switch' | 'and' | 'or' | 'not' | 'nand' | 'nor' | 'xor' | 'led' | 'chip' | 'clock' | 'dff';
export interface Chip { name: string; gates: Gate[]; wires: Wire[]; inputs: string[]; outputs: string[] }
export interface Gate { id: string; kind: Kind; on?: boolean; chip?: Chip; name?: string }
export interface Wire { source: string; sourceHandle?: string | null; target: string; targetHandle?: string | null }
export type Values = Record<string, boolean>;

/** Las piezas que se controlan desde fuera. */
export const isInput = (g: { kind: Kind }) => g.kind === 'switch' || g.kind === 'clock';
/** ¿Hay flip-flops, también dentro de los chips? Entonces la salida depende de la historia y no solo de las entradas. */
export const isClocked = (gates: Gate[]): boolean => gates.some(g => g.kind === 'dff' || (!!g.chip && isClocked(g.chip.gates)));

const LOGIC: Record<Kind, (inputs: boolean[], on: boolean) => boolean> = {
  switch: (_, on) => on,
  clock: (_, on) => on,
  and: ([a, b]) => a && b,
  or: ([a, b]) => a || b,
  not: ([a]) => !a,
  nand: ([a, b]) => !(a && b),
  nor: ([a, b]) => !(a || b),
  xor: ([a, b]) => a !== b,
  led: ([a]) => a,
  dff: () => false,  // solo cambia en un flanco: lo resuelve evaluate()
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
 *
 * Un flip-flop D guarda `a` cuando su reloj `b` sube. Primero se asienta la lógica con las salidas
 * de los flip-flops quietas; después, los que vieron el flanco leen su entrada todos a la vez, como en
 * un circuito real. El último nivel de cada reloj queda en `id:clk`. Sin nivel previo no hay flanco.
 */
export function evaluate(gates: Gate[], wires: Wire[], previous: Values = {}) {
  const flat = flatten(gates, wires);
  const values: Values = {};
  const done = (stable: boolean) => {
    for (const g of gates) g.chip?.outputs.forEach((out, i) => { values[`${g.id}:o${i}`] = values[`${g.id}/${out}`]; });
    return { values, stable };
  };
  for (const g of flat.gates) values[g.id] = previous[g.id] ?? false;
  const from = new Map(flat.wires.map(w => [`${w.target}>${w.targetHandle}`, w.source]));
  const read = (id: string, pin: string) => values[from.get(`${id}>${pin}`)!] ?? false; // entrada suelta = 0
  const flops = flat.gates.filter(g => g.kind === 'dff'), logic = flat.gates.filter(g => g.kind !== 'dff');
  const level: Values = Object.fromEntries(flops.flatMap(g => { const k = `${g.id}:clk`; return k in previous ? [[k, previous[k]]] : []; }));

  for (let edge = 0; edge <= flops.length + 1; edge++) {
    let settled = false;
    for (let pass = 0; pass <= flat.gates.length + 1 && !settled; pass++) {
      settled = true;
      for (const g of logic) {
        const next = LOGIC[g.kind]([read(g.id, 'a'), read(g.id, 'b')], g.on ?? false);
        if (next !== values[g.id]) { values[g.id] = next; settled = false; }
      }
    }
    const rising = flops.filter(g => read(g.id, 'b') && level[`${g.id}:clk`] === false);
    const stored = rising.map(g => read(g.id, 'a'));
    for (const g of flops) values[`${g.id}:clk`] = level[`${g.id}:clk`] = read(g.id, 'b');
    if (!settled) return done(false);
    if (!rising.some((g, i) => values[g.id] !== stored[i])) return done(true);
    rising.forEach((g, i) => { values[g.id] = stored[i]; });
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

/** Etiquetas de entradas (A, B…), relojes (CLK) y salidas (Q1, Q2…) en orden. Respeta los nombres propios y no los repite. */
export function labelParts(parts: Gate[]): Record<string, string> {
  const ends = parts.filter(p => isInput(p) || p.kind === 'led');
  const taken = new Set(ends.map(p => p.name));
  const count = { switch: 0, clock: 0, led: 0 };
  return Object.fromEntries(ends.map(p => {
    let label = p.name;
    while (!label) {
      const n = count[p.kind as keyof typeof count]++;
      const next = p.kind === 'clock' ? (n ? `CLK${n + 1}` : 'CLK') : p.kind === 'led' ? `Q${n + 1}` : n < 26 ? String.fromCharCode(65 + n) : `E${n + 1}`;
      if (!taken.has(next)) label = next;
    }
    return [p.id, label];
  }));
}

/** Estado al encender. Con flip-flops, todo empieza en 0: así un primer 1 en el reloj ya es un flanco. */
export const powerOn = (gates: Gate[], wires: Wire[]): Values =>
  (isClocked(gates) ? evaluate(gates.map(g => ({ ...g, on: false })), wires).values : {});

/** Aplica niveles a las entradas, uno tras otro y con memoria, y lee las salidas en cada momento. */
export function play(gates: Gate[], wires: Wire[], inputs: string[], outputs: string[], levels: string[]) {
  let memory = powerOn(gates, wires);
  return levels.map(bits => {
    const { values, stable } = evaluate(gates.map(g => (inputs.includes(g.id) ? { ...g, on: bits[inputs.indexOf(g.id)] === '1' } : g)), wires, memory);
    memory = values;
    return { out: outputs.map(id => Number(!!values[id])).join(''), stable };
  });
}

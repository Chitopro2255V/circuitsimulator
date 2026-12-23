// Motor de simulación: lógica pura, sin React.
export type Kind = 'switch' | 'and' | 'or' | 'not' | 'nand' | 'nor' | 'xor' | 'led';
export interface Gate { id: string; kind: Kind; on?: boolean }
export interface Wire { source: string; target: string; targetHandle?: string | null }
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
};

/**
 * Propaga señales hasta que nada cambie. `previous` permite circuitos con
 * memoria (latches). `stable: false` indica que el circuito oscila.
 */
export function evaluate(gates: Gate[], wires: Wire[], previous: Values = {}) {
  const values: Values = {};
  for (const g of gates) values[g.id] = previous[g.id] ?? false;

  for (let pass = 0; pass <= gates.length + 1; pass++) {
    let changed = false;
    for (const g of gates) {
      const read = (handle: string) => {
        const w = wires.find(w => w.target === g.id && w.targetHandle === handle);
        return w ? values[w.source] ?? false : false; // entrada suelta = 0
      };
      const next = LOGIC[g.kind]([read('a'), read('b')], g.on ?? false);
      if (next !== values[g.id]) { values[g.id] = next; changed = true; }
    }
    if (!changed) return { values, stable: true };
  }
  return { values, stable: false };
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

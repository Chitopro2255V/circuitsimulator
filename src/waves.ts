import type { Values } from './engine';

/** Cada casilla es medio ciclo del reloj (o un cambio de entrada, si no hay reloj) y guarda sus estados en orden. */
export type History = Values[][];
const MAX_SLOTS = 240;

/** Agrega el estado actual. Una casilla nueva empieza cuando se mueve el reloj; los demás cambios de entrada se reparten dentro de ella. */
export function record(history: History, values: Values, inputs: string[], clocks: string[]): History {
  const slot = history.at(-1), last = slot?.at(-1);
  if (!slot || !last) return [[values]];
  const moved = (ids: string[]) => ids.some(id => !!last[id] !== !!values[id]);
  if (!moved(Object.keys(values))) return history;
  if (moved(clocks.length ? clocks : inputs)) return [...history, [values]].slice(-MAX_SLOTS);
  // Cambiar un cable no hace avanzar el tiempo: solo corrige el estado actual.
  return [...history.slice(0, -1), moved(inputs) ? [...slot, values] : [...slot.slice(0, -1), values]];
}

/** Tramos de una señal, con el tiempo medido en casillas. */
export function runs(history: History, id: string) {
  const out: { from: number; to: number; on: boolean }[] = [];
  history.forEach((slot, i) => slot.forEach((values, j) => {
    const on = !!values[id], to = i + (j + 1) / slot.length, last = out.at(-1);
    if (last?.on === on) last.to = to; else out.push({ from: i + j / slot.length, to, on });
  }));
  return out;
}

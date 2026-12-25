import { describe, expect, it } from 'vitest';
import { record, runs, type History } from './waves';

const play = (states: Record<string, number>[], inputs: string[], clocks: string[]) =>
  states.reduce<History>((h, s) => record(h, Object.fromEntries(Object.entries(s).map(([k, v]) => [k, !!v])), inputs, clocks), []);

describe('diagrama de tiempo', () => {
  it('avanza una casilla por flanco y reparte dentro los demás cambios', () => {
    const h = play([{ clk: 0, d: 0, q: 0 }, { clk: 0, d: 1, q: 0 }, { clk: 1, d: 1, q: 1 }, { clk: 1, d: 1, q: 1 }, { clk: 0, d: 1, q: 1 }], ['clk', 'd'], ['clk']);
    expect(h).toHaveLength(3);
    expect(runs(h, 'clk')).toEqual([{ from: 0, to: 1, on: false }, { from: 1, to: 2, on: true }, { from: 2, to: 3, on: false }]);
    expect(runs(h, 'd')).toEqual([{ from: 0, to: .5, on: false }, { from: .5, to: 3, on: true }]);
    expect(runs(h, 'q')).toEqual([{ from: 0, to: 1, on: false }, { from: 1, to: 3, on: true }]);
  });
  it('sin reloj, cada cambio de una entrada es una casilla; editar cables no avanza el tiempo', () => {
    const h = play([{ s: 0, q: 0 }, { s: 1, q: 1 }, { s: 1, q: 0 }, { s: 0, q: 0 }], ['s'], []);
    expect(h).toHaveLength(3);
    expect(runs(h, 'q')).toEqual([{ from: 0, to: 3, on: false }]);
  });
});

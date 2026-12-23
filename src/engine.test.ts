import { describe, it, expect } from 'vitest';
import { evaluate, truthTable, type Gate, type Wire } from './engine';

const w = (source: string, target: string, targetHandle = 'a'): Wire => ({ source, target, targetHandle });

describe('evaluate', () => {
  it('AND solo enciende con las dos entradas', () => {
    const run = (x: boolean, y: boolean) => evaluate(
      [{ id: 'g', kind: 'and' }, { id: 'x', kind: 'switch', on: x }, { id: 'y', kind: 'switch', on: y }],
      [w('x', 'g'), w('y', 'g', 'b')]).values.g;
    expect([run(false, false), run(true, false), run(true, true)]).toEqual([false, false, true]);
  });

  it('genera la tabla de verdad de XOR', () => {
    const rows = truthTable(
      [{ id: 'x', kind: 'switch' }, { id: 'y', kind: 'switch' }, { id: 'g', kind: 'xor' }],
      [w('x', 'g'), w('y', 'g', 'b')], ['x', 'y'], ['g']);
    expect(rows.map(r => r.out[0])).toEqual([false, true, true, false]);
  });

  it('detecta un circuito que oscila', () => {
    expect(evaluate([{ id: 'n', kind: 'not' }], [w('n', 'n')]).stable).toBe(false);
  });

  it('un latch recuerda su estado', () => {
    // q = a OR q
    const wires = [w('a', 'q'), w('q', 'q', 'b')];
    const gates = (on: boolean): Gate[] => [{ id: 'a', kind: 'switch', on }, { id: 'q', kind: 'or' }];
    const first = evaluate(gates(true), wires).values;
    expect(evaluate(gates(false), wires, first).values.q).toBe(true);
  });
});

import { describe, it, expect } from 'vitest';
import { evaluate, labelParts, truthTable, type Gate, type Wire } from './engine';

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

it('evalúa chips dentro de chips', () => {
  const not: Gate = { id: 'n', kind: 'not' };
  const inv = { name: 'inv', inputs: ['x'], outputs: ['l'], gates: [{ id: 'x', kind: 'switch' as const }, not, { id: 'l', kind: 'led' as const }],
    wires: [w('x', 'n'), w('n', 'l')] };
  const pins = (source: string, target: string): Wire => ({ source, target, sourceHandle: 'o0', targetHandle: 'i0' });
  const double = { ...inv, gates: [inv.gates[0], { id: 'p', kind: 'chip' as const, chip: inv }, { id: 'q', kind: 'chip' as const, chip: inv }, inv.gates[2]],
    wires: [{ source: 'x', target: 'p', targetHandle: 'i0' }, pins('p', 'q'), { source: 'q', sourceHandle: 'o0', target: 'l', targetHandle: 'a' }] };
  for (const on of [false, true]) {
    const { values } = evaluate([{ id: 's', kind: 'switch', on }, { id: 'c', kind: 'chip', chip: double }],
      [{ source: 's', target: 'c', targetHandle: 'i0' }]);
    expect(values['c:o0']).toBe(on);
  }
});

it('nombra entradas y salidas sin repetir los nombres propios', () => {
  const part = (id: string, kind: Gate['kind'], name?: string): Gate => ({ id, kind, name });
  expect(labelParts([part('1', 'switch'), part('2', 'switch', 'A'), part('3', 'switch'), part('4', 'led'), part('5', 'and')]))
    .toEqual({ 1: 'B', 2: 'A', 3: 'C', 4: 'Q1' });
});

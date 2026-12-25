import { describe, it, expect } from 'vitest';
import { CHALLENGES } from './challenges';
import { play, evaluate, labelParts, truthTable, type Gate, type Wire } from './engine';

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

describe('flip-flop D', () => {
  /** Aplica niveles uno tras otro, con memoria, y devuelve el valor de `watch` en cada paso. */
  const play = (gates: Gate[], wires: Wire[], steps: Record<string, number>[], watch: string[]) => {
    const set = (on: Record<string, number>) => gates.map(g => ({ ...g, on: !!on[g.id] }));
    let memory = evaluate(set({}), wires).values;
    return steps.map(s => { memory = evaluate(set(s), wires, memory).values; return watch.map(id => Number(memory[id])).join(''); }).join(' ');
  };
  const clk: Gate = { id: 'clk', kind: 'clock' }, d: Gate = { id: 'd', kind: 'switch' }, ff = (id: string): Gate => ({ id, kind: 'dff' });

  it('guarda D solo cuando el reloj sube', () => {
    expect(play([clk, d, ff('q')], [w('d', 'q'), w('clk', 'q', 'b')],
      [{ d: 1 }, { d: 1, clk: 1 }, { clk: 1 }, {}, { clk: 1 }], ['q'])).toBe('0 1 1 1 0');
  });

  it('un registro de desplazamiento avanza una posición por flanco', () => {
    expect(play([ff('q2'), ff('q1'), clk, d], [w('d', 'q1'), w('clk', 'q1', 'b'), w('q1', 'q2'), w('clk', 'q2', 'b')],
      [{ d: 1, clk: 1 }, {}, { clk: 1 }, {}, { clk: 1 }], ['q1', 'q2'])).toBe('10 10 01 01 00');
  });

  it('un contador con el segundo flip-flop movido por el primero cuenta bien', () => {
    const wires = [w('clk', 'q0', 'b'), w('q0', 'n0'), w('n0', 'q0'), w('n0', 'q1', 'b'), w('q1', 'n1'), w('n1', 'q1')];
    expect(play([clk, ff('q0'), ff('q1'), { id: 'n0', kind: 'not' }, { id: 'n1', kind: 'not' }], wires,
      [{ clk: 1 }, {}, { clk: 1 }, {}, { clk: 1 }, {}, { clk: 1 }], ['q1', 'q0'])).toBe('01 01 10 10 11 11 00');
  });

  it('recuerda dentro de un chip', () => {
    const chip = { name: 'Bit', inputs: ['c', 'x'], outputs: ['l'], gates: [{ id: 'c', kind: 'clock' as const }, { id: 'x', kind: 'switch' as const }, ff('f'), { id: 'l', kind: 'led' as const }],
      wires: [w('x', 'f'), w('c', 'f', 'b'), w('f', 'l')] };
    expect(play([clk, d, { id: 'u', kind: 'chip', chip }], [{ source: 'clk', target: 'u', targetHandle: 'i0' }, { source: 'd', target: 'u', targetHandle: 'i1' }],
      [{ d: 1, clk: 1 }, {}, { clk: 1 }], ['u:o0'])).toBe('1 1 0');
  });

  it('no inventa un flanco al encender ni al recalcular', () => {
    const gates = [{ ...clk, on: true }, { ...d, on: true }, ff('q')], wires = [w('d', 'q'), w('clk', 'q', 'b')];
    const first = evaluate(gates, wires).values;
    expect([first.q, evaluate(gates, wires, first).values.q]).toEqual([false, false]);
  });
});

it('los retos con reloj se superan con la solución esperada y no con un cable directo', () => {
  const check = (title: string, gates: Gate[], wires: Wire[], inputs: string[]) => {
    const goal = CHALLENGES.find(c => c.title === title)!.play!;
    return play(gates, wires, inputs, ['l'], goal.map(p => p[0])).every((r, i) => r.stable && r.out === goal[i][1]);
  };
  const clk: Gate = { id: 'c', kind: 'clock' }, a: Gate = { id: 'a', kind: 'switch' }, q: Gate = { id: 'q', kind: 'dff' }, n: Gate = { id: 'n', kind: 'not' }, l: Gate = { id: 'l', kind: 'led' };
  expect(check('Memoria de un bit', [clk, a, q, l], [w('a', 'q'), w('c', 'q', 'b'), w('q', 'l')], ['c', 'a'])).toBe(true);
  expect(check('Memoria de un bit', [clk, a, l], [w('a', 'l')], ['c', 'a'])).toBe(false);
  expect(check('Divisor de frecuencia', [clk, q, n, l], [w('q', 'n'), w('n', 'q'), w('c', 'q', 'b'), w('q', 'l')], ['c'])).toBe(true);
  expect(check('Divisor de frecuencia', [clk, l], [w('c', 'l')], ['c'])).toBe(false);
});

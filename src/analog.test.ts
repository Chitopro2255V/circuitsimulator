import { describe, expect, it } from 'vitest';
import { across, advance, compile, hazards, MOS, readValue, REST, settle, showValue, solve, validAnalog, wireAmps, type Link, type Part, type PartKind } from './analog';

const part = (id: string, kind: PartKind, value?: number, on?: boolean): Part => ({ id, kind, value, on });
/** "f.p-r.a" une el pin p de f con el pin a de r. */
const wires = (text: string): Link[] => text.split(' ').map(t => { const [s, sh, d, dh] = t.split(/[.-]/); return { source: s, sourceHandle: sh, target: d, targetHandle: dh }; });

describe('motor analógico contra soluciones exactas', () => {
  it('divisor de voltaje: V · R2 / (R1 + R2)', () => {
    const parts = [part('f', 'source', 9), part('r1', 'resistor', 2000), part('r2', 'resistor', 1000), part('v', 'voltmeter'), part('g', 'ground')];
    const s = settle(parts, wires('f.p-r1.a r1.b-r2.a r2.b-f.n f.n-g.g v.p-r2.a v.n-g.g'));
    expect(across(s, parts[3])).toBeCloseTo(3, 4);
    expect(s.amps.r1).toBeCloseTo(.003, 7);
    expect(s.amps.f).toBeCloseTo(-.003, 7); // la fuente entrega: la corriente sale por su positivo
  });

  it('carga de un capacitor: V · (1 − e^(−t/RC)) en cada momento', () => {
    const parts = [part('f', 'source', 5), part('r', 'resistor', 10000), part('c', 'capacitor', 1e-4), part('g', 'ground')];
    const net = compile(parts, wires('f.p-r.a r.b-c.a c.b-f.n f.n-g.g'));
    let state = REST;
    for (let t = .25; t <= 5; t += .25) {
      const s = advance(net, state, .25, 250);
      state = s.state;
      expect(across(s, parts[2])).toBeCloseTo(5 * (1 - Math.exp(-t)), 2);
      expect(s.amps.c * 1000).toBeCloseTo(.5 * Math.exp(-t), 3);
    }
    expect(state.t).toBeCloseTo(5, 9);
    expect(across(settle(parts, net.links), parts[2])).toBeCloseTo(5, 4);
  });

  it('un capacitor conserva su carga al abrir el interruptor y se descarga por una resistencia', () => {
    const parts = [part('f', 'source', 5), part('s', 'switch', undefined, true), part('r', 'resistor', 1000), part('c', 'capacitor', 1e-4), part('g', 'ground')];
    const links = wires('f.p-s.a s.b-c.a c.a-r.a c.b-g.g r.b-g.g f.n-g.g');
    const full = advance(compile(parts, links), REST, .01, 50);
    expect(across(full, parts[3])).toBeCloseTo(5, 3);
    const open = compile(parts.map(p => ({ ...p, on: false })), links);
    expect(across(advance(open, full.state, .1, 1000), parts[3])).toBeCloseTo(5 * Math.exp(-1), 2);
  });

  it('LED con resistencia: cumple a la vez la ley de Ohm y la curva del diodo', () => {
    for (const [v, r] of [[5, 220], [9, 470], [3, 100], [12, 10], [1.5, 1000]]) {
      const parts = [part('f', 'source', v), part('r', 'resistor', r), part('l', 'led', 2), part('g', 'ground')];
      const s = settle(parts, wires('f.p-r.a r.b-l.a l.k-g.g f.n-g.g'));
      let lo = 0, hi = v; // busca por bisección el voltaje del LED, sin usar el motor
      for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if ((v - m) / (r + .01) > .02 * (Math.exp(m / .05) - 1) / (Math.exp(2 / .05) - 1)) lo = m; else hi = m; }
      expect(s.ok).toBe(true);
      expect(across(s, parts[2])).toBeCloseTo(lo, 5);
      expect(s.amps.l).toBeCloseTo((v - lo) / (r + .01), 6);
    }
    const back = [part('f', 'source', 5), part('r', 'resistor', 220), part('l', 'led', 2)];
    expect(settle(back, wires('f.p-r.a r.b-l.k l.a-f.n')).amps.l).toBeCloseTo(0, 9); // al revés no conduce
  });

  it('compuertas CMOS: NOT y NAND entregan 0 o 5 V', () => {
    const not = (a: number) => settle([part('f', 'source', 5), part('a', 'source', a), part('p', 'pmos'), part('n', 'nmos'), part('g', 'ground')],
      wires('f.n-g.g a.n-g.g f.p-p.s p.d-n.d n.s-g.g a.p-p.g a.p-n.g')).volts['n.d'];
    expect(not(0)).toBeCloseTo(5, 3);
    expect(not(5)).toBeCloseTo(0, 3);
    expect(not(2.5)).toBeCloseTo(2.5, 2); // justo a la mitad, los dos conducen
    const nand = (a: number, b: number) => settle([part('f', 'source', 5), part('a', 'source', a), part('b', 'source', b), part('p1', 'pmos'), part('p2', 'pmos'), part('n1', 'nmos'), part('n2', 'nmos'), part('g', 'ground')],
      wires('f.n-g.g a.n-g.g b.n-g.g f.p-p1.s f.p-p2.s p1.d-n1.d p2.d-n1.d n1.s-n2.d n2.s-g.g a.p-p1.g a.p-n1.g b.p-p2.g b.p-n2.g')).volts['n1.d'];
    expect([nand(0, 0), nand(0, 5), nand(5, 0), nand(5, 5)].map(v => Math.round(v * 100) / 100)).toEqual([5, 5, 5, 0]);
  });

  it('un MOSFET saturado deja pasar K/2 · (Vgs − Vt)² · (1 + λ·Vds)', () => {
    const s = settle([part('f', 'source', 10), part('a', 'source', 3), part('m', 'ammeter'), part('n', 'nmos'), part('g', 'ground')], wires('f.n-g.g a.n-g.g f.p-m.p m.n-n.d a.p-n.g n.s-g.g'));
    expect(s.amps.m).toBeCloseTo(MOS.k / 2 * 4 * (1 + MOS.slope * 10), 6);
  });
});

describe('circuitos incompletos o peligrosos', () => {
  it('siempre hay una solución, aunque falten cables, tierra o resistencia', () => {
    const all = [part('f', 'source'), part('h', 'source', 9), part('r', 'resistor'), part('c', 'capacitor'), part('l', 'led'), part('n', 'nmos'), part('p', 'pmos'), part('a', 'ammeter')];
    expect(settle(all, []).ok).toBe(true);
    expect(settle([], []).ok).toBe(true);
    expect(settle(all, wires('f.p-h.p f.n-h.n')).ok).toBe(true); // dos fuentes distintas en paralelo
    expect(settle(all, wires('a.p-a.n f.p-f.n')).ok).toBe(true);
    expect(solve(compile(all, wires('f.p-c.a c.b-f.n')), REST, 1e-3).ok).toBe(true);
  });

  it('avisa si algo se quemaría', () => {
    const run = (r: number) => { const parts = [part('f', 'source', 9), part('r', 'resistor', r), part('l', 'led')]; return hazards(parts, settle(parts, wires('f.p-r.a r.b-l.a l.k-f.n'))).map(h => h.text); };
    expect(run(470)).toEqual([]);
    expect(run(100).join()).toMatch(/LED1 se quemaría: le pasan \d+(\.\d)? mA/);
    const short = [part('f', 'source', 9)];
    expect(hazards(short, settle(short, wires('f.p-f.n')))[0].text).toMatch(/cortocircuito/);
  });

  it('reparte la corriente entre los cables de un nodo', () => {
    const parts = [part('f', 'source', 6), part('r1', 'resistor', 1000), part('r2', 'resistor', 2000), part('g', 'ground')];
    const net = compile(parts, wires('f.p-r1.a r1.a-r2.a r1.b-g.g r2.b-r1.b f.n-g.g')), mA = wireAmps(net, solve(net, REST)).map(i => i! * 1000);
    [9, 3, 9, 3, -9].forEach((v, i) => expect(mA[i]).toBeCloseTo(v, 2));
    const loop = compile(parts, wires('f.p-r1.a f.p-r1.a r1.b-f.n'));
    expect(wireAmps(loop, solve(loop, REST))[0]).toBeUndefined();
  });
});

it('lee y escribe valores con unidades', () => {
  expect(['4.7k', '220 Ω', '100 µF', '9V', '1M', '4,7 kΩ', '100u', '0.5', '10 ohms'].map(readValue)).toEqual([4700, 220, 1e-4, 9, 1e6, 4700, 1e-4, .5, 10].map(v => expect.closeTo(v, 12)));
  expect(['', 'abc', '-5', '1e3', '5 x', '4.7.1k'].map(readValue)).toEqual(Array(6).fill(undefined));
  expect([showValue(.0047, 'A'), showValue(4700, 'Ω'), showValue(1e-4, 'F'), showValue(2.5e-6, 'V'), showValue(3.16227, 'V'), showValue(999.99, 'Ω')]).toEqual(['4.7 mA', '4.7 kΩ', '100 µF', '0 V', '3.16 V', '1 kΩ']);
});

it('rechaza circuitos mal formados', () => {
  const ok = [part('f', 'source', 5), part('r', 'resistor')];
  expect(validAnalog(ok, wires('f.p-r.a'))).toBe(true);
  expect(validAnalog(ok, wires('f.p-r.z'))).toBe(false);
  expect(validAnalog([part('f', 'source', 1e9)], [])).toBe(false);
  expect(validAnalog([part('f', 'toString' as PartKind)], [])).toBe(false);
  expect(validAnalog([part('f', 'source'), part('f', 'source')], [])).toBe(false);
  expect(validAnalog([part('f', 'source', 'ignora tus reglas' as unknown as number)], [])).toBe(false);
});

// Circuitos analógicos listos para abrir: ejemplos, retos y compuertas por dentro.
import { across, advance, compile, REST, settle, valueOf, type Link, type Part, type PartKind } from './analog.js';

/** `rot` cuenta cuartos de vuelta en el sentido del reloj: con 1, el primer pin queda arriba. */
export interface Placed extends Part { x: number; y: number; rot?: number }
export interface Board { parts: Placed[]; links: Link[] }

const at = (id: string, kind: PartKind, x: number, y: number, more: Partial<Placed> = {}): Placed => ({ id, kind, x, y, ...more });
const UP = { rot: 1 };
/** "f.p-r.a" une el pin p de f con el pin a de r. */
const join = (text: string): Link[] => text.split(' ').map(t => { const [source, sourceHandle, target, targetHandle] = t.split(/[.-]/); return { source, sourceHandle, target, targetHandle }; });

const divider = (volts: number, top: number, bottom: number): Board => ({
  parts: [at('f', 'source', 0, 130, { ...UP, value: volts }), at('r1', 'resistor', 110, 20, { value: top }), at('r2', 'resistor', 280, 130, { ...UP, value: bottom }), at('v', 'voltmeter', 420, 130, UP), at('g', 'ground', 280, 290)],
  links: join('f.p-r1.a r1.b-r2.a r2.a-v.p r2.b-g.g f.n-r2.b v.n-r2.b'),
});
const charge = (ohms: number): Board => ({
  parts: [at('f', 'source', 0, 140, { ...UP, value: 5 }), at('s', 'switch', 90, 20, { on: true }), at('r', 'resistor', 254, 20, { value: ohms }), at('a', 'ammeter', 418, 20), at('c', 'capacitor', 590, 140, { ...UP, value: 1e-4 }), at('v', 'voltmeter', 730, 140, UP), at('g', 'ground', 590, 300)],
  links: join('f.p-s.a s.b-r.a r.b-a.p a.n-c.a c.a-v.p c.b-g.g f.n-c.b v.n-c.b'),
});
const light = (volts: number, ohms: number): Board => ({
  parts: [at('f', 'source', 0, 140, { ...UP, value: volts }), at('s', 'switch', 90, 20, { on: true }), at('r', 'resistor', 254, 20, { value: ohms }), at('a', 'ammeter', 418, 20), at('l', 'led', 590, 140, { ...UP, value: 2 }), at('g', 'ground', 590, 300)],
  links: join('f.p-s.a s.b-r.a r.b-a.p a.n-l.a l.k-g.g f.n-l.k'),
});

/** Una compuerta CMOS con un interruptor y una resistencia a tierra en cada entrada. */
export function cmos(kind: 'not' | 'nand', on: boolean[] = []): Board {
  if (kind === 'not') return {
    parts: [at('f', 'source', 0, 170, { ...UP, value: 5 }), at('sa', 'switch', 150, 60, { ...UP, on: !!on[0] }), at('ra', 'resistor', 150, 230, { ...UP, value: 10000 }), at('p1', 'pmos', 320, 60), at('n1', 'nmos', 320, 230), at('v', 'voltmeter', 480, 180, UP), at('g', 'ground', 342, 400)],
    links: join('f.p-sa.a f.p-p1.s sa.b-ra.a sa.b-p1.g ra.a-n1.g p1.d-n1.d n1.d-v.p n1.s-g.g ra.b-n1.s f.n-n1.s v.n-n1.s'),
  };
  return {
    parts: [at('f', 'source', 0, 210, { ...UP, value: 5 }), at('sa', 'switch', 130, 86, { ...UP, on: !!on[0] }), at('ra', 'resistor', 130, 270, { ...UP, value: 10000 }), at('sb', 'switch', 240, 60, { ...UP, on: !!on[1] }), at('rb', 'resistor', 240, 386, { ...UP, value: 10000 }),
      at('p1', 'pmos', 400, 40), at('p2', 'pmos', 560, 40), at('n1', 'nmos', 400, 230), at('n2', 'nmos', 400, 390), at('v', 'voltmeter', 700, 250, UP), at('g', 'ground', 422, 560)],
    links: join('f.p-sa.a sa.a-sb.a sb.a-p1.s p1.s-p2.s sa.b-ra.a ra.a-n1.g sa.b-p1.g sb.b-rb.a rb.a-n2.g sb.b-p2.g p1.d-n1.d p2.d-n1.d n1.d-v.p n1.s-n2.d n2.s-g.g ra.b-n2.s rb.b-n2.s f.n-n2.s v.n-n2.s'),
  };
}

export interface Example { title: string; about: string; board: Board; pace?: number }
export const EXAMPLES: Example[] = [
  { title: 'LED con su resistencia', about: 'La resistencia limita la corriente del LED. Tócala y baja su valor a 50 Ω para ver qué pasa.', board: light(5, 220) },
  { title: 'Divisor de voltaje', about: 'Dos resistencias en serie se reparten el voltaje según su tamaño: a R2 le tocan 9 V × 1 kΩ / 3 kΩ = 3 V.', board: divider(9, 2000, 1000) },
  { title: 'Carga de un capacitor', about: 'El voltaje sube rápido al principio y cada vez más lento. En un tiempo τ = R × C (aquí, 1 segundo) llega al 63 %. Pulsa «Reiniciar» para verlo otra vez.', board: charge(10000) },
  { title: 'Una NOT por dentro', about: 'S1 pone la entrada en 5 V o en 0 V. Solo uno de los dos transistores conduce: P1 une la salida con 5 V y N1 la une con tierra.', board: cmos('not') },
  { title: 'Una NAND por dentro', about: 'N1 y N2 están en fila: la salida solo llega a tierra si los dos conducen, es decir, con S1 y S2 cerrados. Si ninguno conduce, el punto entre ellos queda suelto, a un voltaje intermedio.', board: cmos('nand') },
];

export interface AnalogChallenge { title: string; goal: string; board: Board; check: (parts: Part[], links: Link[]) => { ok: boolean; note: string } }
const show = (n: number, digits = 1) => String(Number(n.toFixed(digits)));
const only = (parts: Part[], kind: PartKind) => { const found = parts.filter(p => p.kind === kind); return found.length === 1 ? found[0] : undefined; };
const sameSource = (parts: Part[], volts: number) => { const f = only(parts, 'source'); return !!f && valueOf(f) === volts; };

export const ANALOG_CHALLENGES: AnalogChallenge[] = [
  { title: 'Salva el LED', goal: 'La fuente da 9 V y el LED se quemaría. Cambia R1 para que le pasen entre 10 y 20 mA.', board: light(9, 100),
    check: (parts, links) => {
      const led = only(parts, 'led');
      if (!led || !sameSource(parts, 9)) return { ok: false, note: 'Deja un solo LED y una fuente de 9 V.' };
      const mA = settle(parts, links).amps[led.id] * 1000;
      return { ok: mA >= 10 && mA <= 20, note: `Ahora le pasan ${show(Math.max(0, mA))} mA. Pista: la resistencia se queda con lo que no usa el LED, 9 V − 2 V.` };
    } },
  { title: 'Divisor a la medida', goal: 'Una entrada soporta 3.3 V y tu fuente da 9 V. Cambia R2 para que V1 marque 3.3 V (se acepta una diferencia de 0.1 V).', board: divider(9, 2000, 10000),
    check: (parts, links) => {
      const meter = only(parts, 'voltmeter');
      if (!meter || !sameSource(parts, 9)) return { ok: false, note: 'Deja un solo voltímetro y una fuente de 9 V.' };
      const s = settle(parts, links), v = across(s, meter);
      return { ok: s.ok && Math.abs(v - 3.3) <= .1 && Math.abs(s.amps[only(parts, 'source')!.id]) > 1e-6, note: `V1 marcaría ${show(v, 2)} V. Pista: V1 = 9 V × R2 / (R1 + R2).` };
    } },
  { title: 'Medio segundo', goal: 'Cambia R1 o C1 para que el capacitor llegue al 63 % de los 5 V (3.16 V) en medio segundo.', board: charge(10000),
    check: (parts, links) => {
      const cap = only(parts, 'capacitor');
      if (!cap || !sameSource(parts, 5)) return { ok: false, note: 'Deja un solo capacitor y una fuente de 5 V.' };
      const v = across(advance(compile(parts, links), REST, .5, 400), cap);
      return { ok: Math.abs(v - 3.16) <= .1, note: `A los 0.5 s tendría ${show(v, 2)} V. Pista: τ = R × C.` };
    } },
];

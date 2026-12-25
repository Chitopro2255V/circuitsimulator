import type { Kind } from './engine.js';

export interface Challenge {
  title: string; goal: string; inputs: number; outputs: number; // `inputs` no cuenta el reloj
  allowed: Kind[]; solve: (bits: boolean[]) => boolean[];
  /** Retos con reloj: niveles de CLK, A, B… y la salida esperada en cada momento. No hay tabla de verdad que los describa. */
  play?: [levels: string, out: string][];
}

export const CHALLENGES: Challenge[] = [
  { title: 'NOT con una NAND', goal: 'Q1 es lo contrario de A.', inputs: 1, outputs: 1,
    allowed: ['nand'], solve: ([a]) => [!a] },
  { title: 'Alarma de casa', goal: 'Q1 suena si la puerta (A) está abierta y la alarma (B) activada, o si se pulsa pánico (C).', inputs: 3, outputs: 1,
    allowed: ['and', 'or', 'not'], solve: ([a, b, c]) => [(a && b) || c] },
  { title: 'OR con puras NAND', goal: 'Q1 enciende si A o B están en 1.', inputs: 2, outputs: 1,
    allowed: ['nand'], solve: ([a, b]) => [a || b] },
  { title: 'XOR desde cero', goal: 'Q1 enciende si A y B son distintos.', inputs: 2, outputs: 1,
    allowed: ['and', 'or', 'not'], solve: ([a, b]) => [a !== b] },
  { title: 'Detector de iguales', goal: 'Q1 enciende si A y B son iguales.', inputs: 2, outputs: 1,
    allowed: ['and', 'or', 'not'], solve: ([a, b]) => [a === b] },
  { title: 'Medio sumador', goal: 'Suma A + B: Q1 es la suma y Q2 el acarreo.', inputs: 2, outputs: 2,
    allowed: ['and', 'or', 'not', 'xor'], solve: ([a, b]) => [a !== b, a && b] },
  { title: 'Voto de mayoría', goal: 'Q1 enciende si al menos dos de A, B y C están en 1.', inputs: 3, outputs: 1,
    allowed: ['and', 'or', 'not'], solve: ([a, b, c]) => [(a && b) || (a && c) || (b && c)] },
  { title: 'Selector de señal', goal: 'Si C es 0, Q1 copia A; si C es 1, copia B.', inputs: 3, outputs: 1,
    allowed: ['and', 'or', 'not'], solve: ([a, b, c]) => [c ? b : a] },
  { title: 'Memoria de un bit', goal: 'Q1 guarda A justo cuando CLK sube de 0 a 1, y lo conserva hasta la siguiente subida.', inputs: 1, outputs: 1,
    allowed: ['clock', 'dff', 'not'], solve: () => [], play: [['00', '0'], ['01', '0'], ['11', '1'], ['10', '1'], ['00', '1'], ['10', '0'], ['11', '0'], ['01', '0'], ['11', '1']] },
  { title: 'Divisor de frecuencia', goal: 'Q1 empieza en 0 y cambia con cada subida de CLK: late a la mitad de velocidad.', inputs: 0, outputs: 1,
    allowed: ['clock', 'dff', 'not'], solve: () => [], play: [['0', '0'], ['1', '1'], ['0', '1'], ['1', '0'], ['0', '0'], ['1', '1'], ['0', '1'], ['1', '0']] },
  { title: 'Jefe final: sumador completo', goal: 'Suma A + B + C: Q1 es la suma y Q2 el acarreo.', inputs: 3, outputs: 2,
    allowed: ['and', 'or', 'not', 'xor'], solve: ([a, b, c]) => [(a !== b) !== c, (a && b) || (c && (a !== b))] },
];

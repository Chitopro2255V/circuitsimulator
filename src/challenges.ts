import type { Kind } from './engine';

export interface Challenge {
  title: string; goal: string; inputs: number; outputs: number;
  allowed: Kind[]; solve: (bits: boolean[]) => boolean[];
}

export const CHALLENGES: Challenge[] = [
  { title: 'OR con puras NAND', goal: 'Q1 enciende si A o B están en 1.', inputs: 2, outputs: 1,
    allowed: ['nand'], solve: ([a, b]) => [a || b] },
  { title: 'XOR desde cero', goal: 'Q1 enciende si A y B son distintos.', inputs: 2, outputs: 1,
    allowed: ['and', 'or', 'not'], solve: ([a, b]) => [a !== b] },
  { title: 'Medio sumador', goal: 'Suma A + B: Q1 es la suma y Q2 el acarreo.', inputs: 2, outputs: 2,
    allowed: ['and', 'or', 'not', 'xor'], solve: ([a, b]) => [a !== b, a && b] },
  { title: 'Voto de mayoría', goal: 'Q1 enciende si al menos dos de A, B y C están en 1.', inputs: 3, outputs: 1,
    allowed: ['and', 'or', 'not'], solve: ([a, b, c]) => [(a && b) || (a && c) || (b && c)] },
];

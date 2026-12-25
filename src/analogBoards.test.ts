import { describe, expect, it } from 'vitest';
import { across, hazards, settle, validAnalog } from './analog';
import { ANALOG_CHALLENGES, cmos, EXAMPLES, type Board } from './analogBoards';

const output = (b: Board) => across(settle(b.parts, b.links), b.parts.find(p => p.kind === 'voltmeter')!);

describe('circuitos analógicos listos', () => {
  it('todos son válidos, tienen solución y no queman nada, salvo el reto del LED', () => {
    for (const { title, board } of [...EXAMPLES, ...ANALOG_CHALLENGES]) {
      expect(validAnalog(board.parts, board.links), title).toBe(true);
      const s = settle(board.parts, board.links);
      expect(s.ok, title).toBe(true);
      expect(hazards(board.parts, s).length, title).toBe(title === 'Salva el LED' ? 2 : 0); // el LED y la resistencia de 100 Ω
    }
  });

  it('las compuertas por dentro cumplen su tabla de verdad', () => {
    expect([false, true].map(a => Math.round(output(cmos('not', [a]))))).toEqual([5, 0]);
    expect([[false, false], [false, true], [true, false], [true, true]].map(on => Math.round(output(cmos('nand', on))))).toEqual([5, 5, 5, 0]);
  });

  it('cada reto empieza sin resolver y se resuelve con el valor correcto', () => {
    const fixes: [string, string, number][] = [['Salva el LED', 'r', 470], ['Divisor a la medida', 'r2', 1158], ['Medio segundo', 'r', 5000]];
    for (const [title, id, value] of fixes) {
      const { board, check } = ANALOG_CHALLENGES.find(c => c.title === title)!;
      expect(check(board.parts, board.links).ok, title).toBe(false);
      expect(check(board.parts.map(p => (p.id === id ? { ...p, value } : p)), board.links).ok, title).toBe(true);
    }
    const [led] = ANALOG_CHALLENGES; // bajar la fuente no cuenta
    expect(led.check(led.board.parts.map(p => (p.id === 'f' ? { ...p, value: 3.5 } : p)), led.board.links).ok).toBe(false);
  });
});

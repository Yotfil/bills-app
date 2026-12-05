import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import { latestEntries } from '../recentEntries';
import { accountRef, makeTxn } from './fixtures';
import type { TransactionDraft } from '../types';

// CLAUDE.md §16.1 — "Lo último que anotaste" en la pantalla Anotar. Manda el momento en que se
// anotó (no la fecha del movimiento): lo recién guardado sale arriba aunque sea de ayer. En los tests
// ese momento se guarda en `note` (vacío = aún sin confirmar por el servidor).
const at = (concept: string, capturedAt: number | null, partial: Partial<TransactionDraft> = {}) =>
  makeTxn({ concept, note: capturedAt === null ? null : String(capturedAt), ...partial });
const capturedAt = (t: TransactionDraft) => (t.note === null ? null : Number(t.note));
const concepts = (list: TransactionDraft[]) => list.map((t) => t.concept);

describe('latestEntries', () => {
  it('ordena por el momento en que se anotó, lo más reciente primero', () => {
    const list = [at('Almuerzo', 100), at('Café', 300), at('Taxi', 200)];
    expect(concepts(latestEntries(list, { limit: 5, capturedAt }))).toEqual([
      'Café',
      'Taxi',
      'Almuerzo',
    ]);
  });

  it('un gasto de ayer anotado hace un momento sale primero (no manda la fecha)', () => {
    // La lista llega ordenada por fecha: lo de hoy antes que lo de ayer. Las fechas son distintas a
    // propósito: ordenar por fecha dejaría "Hoy temprano" primero.
    const today = Timestamp.fromDate(new Date(2026, 11, 5, 12));
    const yesterday = Timestamp.fromDate(new Date(2026, 11, 4, 12));
    const list = [
      at('Hoy temprano', 100, { date: today }),
      at('De ayer, recién anotado', 500, { date: yesterday }),
    ];
    expect(concepts(latestEntries(list, { limit: 5, capturedAt }))[0]).toBe(
      'De ayer, recién anotado',
    );
  });

  it('lo que aún no confirma el servidor es lo último que se anotó: va primero', () => {
    const list = [at('Confirmado', 900), at('Pendiente', null)];
    expect(concepts(latestEntries(list, { limit: 5, capturedAt }))).toEqual([
      'Pendiente',
      'Confirmado',
    ]);
  });

  it('se queda con los primeros `limit`', () => {
    const list = [1, 2, 3, 4, 5, 6, 7].map((n) => at(`M${n}`, n));
    expect(concepts(latestEntries(list, { limit: 5, capturedAt }))).toEqual([
      'M7',
      'M6',
      'M5',
      'M4',
      'M3',
    ]);
  });

  it('si dos empatan, conserva el orden en que llegaron', () => {
    const list = [
      at('Primero', 100),
      at('Segundo', 100),
      at('Pendiente A', null),
      at('Pendiente B', null),
    ];
    expect(concepts(latestEntries(list, { limit: 5, capturedAt }))).toEqual([
      'Pendiente A',
      'Pendiente B',
      'Primero',
      'Segundo',
    ]);
  });

  it('incluye todos los tipos: ingresos, pagos de fijos y ajustes también son movimientos', () => {
    const list = [
      at('Sueldo', 3, {
        type: 'income',
        categoryId: null,
        source: null,
        destination: accountRef('a'),
      }),
      at('Arriendo', 2, { fixedMonthlyId: 'fx-1' }),
      at('Ajuste', 1, { type: 'adjustment', adjustmentDirection: 'decrease' }),
    ];
    expect(concepts(latestEntries(list, { limit: 5, capturedAt }))).toEqual([
      'Sueldo',
      'Arriendo',
      'Ajuste',
    ]);
  });

  it('no cambia la lista original', () => {
    const list = [at('A', 1), at('B', 2)];
    latestEntries(list, { limit: 5, capturedAt });
    expect(concepts(list)).toEqual(['A', 'B']);
  });
});

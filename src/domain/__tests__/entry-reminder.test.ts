import { describe, expect, it } from 'vitest';
import { missedEntriesOn } from '../entryReminder';
import { accountRef, makeTxn } from './fixtures';

// CLAUDE.md §16.1 — Recordatorio dentro de la app: "Ayer no anotaste nada. ¿Te pones al día?". El
// día de cada movimiento ('YYYY-MM-DD') llega como `dayOf`; en los tests lo guardamos en `note`.
const dayOf = (t: { note: string | null }) => t.note ?? '';
const on = (day: string, partial = {}) => makeTxn({ note: day, ...partial });
const YESTERDAY = '2026-12-04';

describe('missedEntriesOn', () => {
  it('avisa si ese día no hay nada anotado a mano', () => {
    expect(missedEntriesOn([on('2026-12-01')], YESTERDAY, dayOf)).toBe(true);
  });

  it('no avisa si ese día anotaste algo (gasto, ingreso, transferencia o abono)', () => {
    expect(missedEntriesOn([on('2026-12-01'), on(YESTERDAY)], YESTERDAY, dayOf)).toBe(false);
    const income = on(YESTERDAY, {
      type: 'income',
      categoryId: null,
      source: null,
      destination: accountRef('acc-1'),
    });
    expect(missedEntriesOn([on('2026-12-01'), income], YESTERDAY, dayOf)).toBe(false);
    const transfer = on(YESTERDAY, {
      type: 'transfer',
      categoryId: null,
      destination: accountRef('acc-2'),
    });
    expect(missedEntriesOn([on('2026-12-01'), transfer], YESTERDAY, dayOf)).toBe(false);
    const debtPayment = on(YESTERDAY, {
      type: 'debt_payment',
      categoryId: null,
      destination: { kind: 'card', id: 'tc' },
    });
    expect(missedEntriesOn([on('2026-12-01'), debtPayment], YESTERDAY, dayOf)).toBe(false);
  });

  it('los cobros automáticos de fijos y los ajustes no cuentan como "anotar"', () => {
    const txns = [
      on('2026-12-01'),
      on(YESTERDAY, { fixedMonthlyId: 'fx-netflix' }),
      on(YESTERDAY, { type: 'adjustment', adjustmentDirection: 'decrease' }),
    ];
    expect(missedEntriesOn(txns, YESTERDAY, dayOf)).toBe(true);
  });

  it('no molesta a quien todavía no ha anotado nada antes de ese día', () => {
    expect(missedEntriesOn([], YESTERDAY, dayOf)).toBe(false);
    expect(missedEntriesOn([on('2026-12-05')], YESTERDAY, dayOf)).toBe(false);
  });

  it('un gasto anotado a mano y luego enlazado a un fijo ("Ya lo anoté") sigue contando', () => {
    const linked = on(YESTERDAY, { fixedMonthlyId: 'fx-luz', fixedLinkedByOwner: true });
    expect(missedEntriesOn([on('2026-12-01'), linked], YESTERDAY, dayOf)).toBe(false);
  });

  it('lo que crea un cuadre no cuenta como anotado (PR 11)', () => {
    const cuadre = on(YESTERDAY, { cuadre: 'unrecorded_expense' });
    expect(missedEntriesOn([on('2026-12-01'), cuadre], YESTERDAY, dayOf)).toBe(true);
  });
});

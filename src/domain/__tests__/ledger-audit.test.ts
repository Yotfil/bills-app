import { describe, expect, it } from 'vitest';
import { auditFixedPayments } from '../ledgerAudit';
import type { Transaction } from '../types';
import { STUB_TS, makeFixed, makeTxn } from './fixtures';

// Etapa 2, PR 6 — Diagnóstico que acompaña a Recalcular: pagos de fijos repetidos o sueltos y fijos del
// mes repetidos. Solo los lista; el dueño decide qué borrar.

function txn(id: string, partial: Partial<Transaction> = {}): Transaction {
  return { id, createdAt: STUB_TS, updatedAt: STUB_TS, schemaVersion: 1, ...makeTxn(partial) };
}

describe('auditFixedPayments', () => {
  it('un fijo pagado con su único movimiento no deja nada que revisar', () => {
    const audit = auditFixedPayments(
      [txn('t1', { fixedMonthlyId: 'fx-1' }), txn('t2')],
      [makeFixed({ id: 'fx-1', status: 'paid', transactionId: 't1' })],
    );
    expect(audit).toEqual({
      duplicatePayments: [],
      orphanPayments: [],
      missingPayments: [],
      repeatedFixeds: [],
    });
  });

  it('dos movimientos que pagan el mismo fijo son un pago repetido, y marca el que el fijo reconoce', () => {
    const audit = auditFixedPayments(
      [
        txn('t1', { fixedMonthlyId: 'fx-1', concept: 'Luz', amount: 230_000 }),
        txn('t2', { fixedMonthlyId: 'fx-1', concept: 'Luz', amount: 230_000 }),
      ],
      [makeFixed({ id: 'fx-1', status: 'paid', transactionId: 't2' })],
    );
    expect(audit.duplicatePayments).toHaveLength(1);
    const [dup] = audit.duplicatePayments;
    expect(dup?.fixedMonthlyId).toBe('fx-1');
    expect(dup?.fixed).toEqual({ id: 'fx-1', name: 'Luz', month: '2026-06', status: 'paid' });
    expect(dup?.payments.map((p) => [p.id, p.linkedToFixed])).toEqual([
      ['t1', false],
      ['t2', true],
    ]);
    // Los repetidos no se cuentan además como sueltos.
    expect(audit.orphanPayments).toEqual([]);
  });

  it('un movimiento cuyo fijo ya no existe es un pago suelto', () => {
    const audit = auditFixedPayments([txn('t1', { fixedMonthlyId: 'fx-borrado' })], []);
    expect(audit.orphanPayments).toEqual([
      expect.objectContaining({
        fixedMonthlyId: 'fx-borrado',
        fixed: null,
        reason: 'fixed_missing',
        payment: expect.objectContaining({ id: 't1', linkedToFixed: false }),
      }),
    ]);
  });

  it('un movimiento cuyo fijo no apunta a él (pendiente u otro movimiento) es un pago suelto', () => {
    const audit = auditFixedPayments(
      [txn('t1', { fixedMonthlyId: 'fx-1' }), txn('t2', { fixedMonthlyId: 'fx-2' })],
      [
        makeFixed({ id: 'fx-1', status: 'pending', transactionId: null }),
        makeFixed({ id: 'fx-2', templateId: 'tpl-2', status: 'paid', transactionId: 't9' }),
      ],
    );
    expect(audit.orphanPayments.map((o) => [o.payment.id, o.reason])).toEqual([
      ['t1', 'fixed_points_elsewhere'],
      ['t2', 'fixed_points_elsewhere'],
    ]);
  });

  it('un fijo que apunta a su movimiento pero ya no figura pagado deja el pago suelto', () => {
    // Un dispositivo con copia vieja devolvió a pendiente un fijo que otro ya había pagado (antes pasaba
    // al deshacer "destinado"): el `transactionId` quedó. Pagarlo de nuevo lo duplicaría.
    const audit = auditFixedPayments(
      [txn('t1', { fixedMonthlyId: 'fx-1' }), txn('t2', { fixedMonthlyId: 'fx-2' })],
      [
        makeFixed({ id: 'fx-1', status: 'pending', transactionId: 't1' }),
        makeFixed({ id: 'fx-2', templateId: 'tpl-2', status: 'pending', transactionId: 't2' }),
      ],
    );
    expect(
      audit.orphanPayments.map((o) => [o.payment.id, o.reason, o.payment.linkedToFixed]),
    ).toEqual([
      ['t1', 'fixed_not_paid', false],
      ['t2', 'fixed_not_paid', false],
    ]);
    expect(audit.missingPayments).toEqual([]);
  });

  it('un fijo enlazado con "Ya lo anoté" y reconocido no deja nada que revisar', () => {
    const audit = auditFixedPayments(
      [txn('t1', { fixedMonthlyId: 'fx-1', fixedLinkedByOwner: true })],
      [makeFixed({ id: 'fx-1', status: 'paid', transactionId: 't1', paidByLink: true })],
    );
    expect(audit.orphanPayments).toEqual([]);
    expect(audit.duplicatePayments).toEqual([]);
  });

  it('marca el pago suelto que anotó el dueño (borrarlo quitaría un gasto real)', () => {
    const audit = auditFixedPayments(
      [txn('t1', { fixedMonthlyId: 'fx-borrado', fixedLinkedByOwner: true })],
      [],
    );
    expect(audit.orphanPayments[0]?.payment.linkedByOwner).toBe(true);
  });

  it('un fijo pagado cuyo movimiento ya no existe es un pago perdido', () => {
    const audit = auditFixedPayments(
      [],
      [makeFixed({ id: 'fx-1', status: 'paid', transactionId: 't-borrado' })],
    );
    expect(audit.missingPayments).toEqual([
      {
        fixed: { id: 'fx-1', name: 'Luz', month: '2026-06', status: 'paid' },
        transactionId: 't-borrado',
      },
    ]);
  });

  it('no marca los fijos que se dieron por pagados sin movimiento (versión anterior)', () => {
    const audit = auditFixedPayments(
      [],
      [makeFixed({ id: 'fx-1', status: 'paid', transactionId: null })],
    );
    expect(audit.missingPayments).toEqual([]);
  });

  it('la misma plantilla dos veces en un mes es un fijo repetido; en meses distintos, no', () => {
    const audit = auditFixedPayments(
      [],
      [
        makeFixed({ id: 'a', month: '2026-06', templateId: 'tpl-1' }),
        makeFixed({ id: 'b', month: '2026-06', templateId: 'tpl-1', status: 'paid' }),
        makeFixed({ id: 'c', month: '2026-07', templateId: 'tpl-1' }),
        makeFixed({ id: 'd', month: '2026-06', templateId: 'tpl-2' }),
      ],
    );
    expect(audit.repeatedFixeds).toEqual([
      {
        month: '2026-06',
        templateId: 'tpl-1',
        fixeds: [
          { id: 'a', name: 'Luz', month: '2026-06', status: 'pending' },
          { id: 'b', name: 'Luz', month: '2026-06', status: 'paid' },
        ],
      },
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import { fixedLinkCandidates, fixedLinkError } from '../fixedLinkCandidates';
import { accountRef, cardRef, loanRef, makeFixed, makeTxn, STUB_TS } from './fixtures';
import type { Transaction, TransactionDraft } from '../types';

// D2 (Etapa 2, PR 5): "Ya lo anoté" enlaza un fijo con el movimiento que el dueño ya anotó a mano, en
// vez de marcarlo pagado sin movimiento. Se sugieren los del mes del fijo, del tipo compatible y sin
// enlace a otro fijo; primero los de la misma categoría (o deuda) y el monto más parecido.
const onDay = (iso: string) => Timestamp.fromDate(new Date(`${iso}T12:00:00`));

function txn(id: string, partial: Partial<TransactionDraft> = {}): Transaction {
  return {
    id,
    createdAt: STUB_TS,
    updatedAt: STUB_TS,
    schemaVersion: 1,
    ...makeTxn({ date: onDay('2026-12-10'), ...partial }),
  };
}

const luz = makeFixed({
  id: 'fx-luz',
  month: '2026-12',
  name: 'Luz',
  budgetedAmount: 230_000,
  categoryId: 'cat-servicios',
  payKind: 'expense',
});

const ids = (list: Transaction[]) => list.map((t) => t.id);

describe('fixedLinkCandidates', () => {
  it('ofrece los gastos del mes del fijo y de los meses vecinos que no están enlazados', () => {
    const candidates = fixedLinkCandidates(luz, [
      txn('luz-diciembre', { categoryId: 'cat-servicios', amount: 215_000 }),
      // Pagada el 2 de enero o el 28 de noviembre: los meses vecinos también cuentan.
      txn('enero', { categoryId: 'cat-servicios', date: onDay('2027-01-02'), amount: 215_000 }),
      txn('noviembre', { categoryId: 'cat-servicios', date: onDay('2026-11-28'), amount: 215_000 }),
      txn('octubre', { categoryId: 'cat-servicios', date: onDay('2026-10-28') }),
      txn('ya-enlazado', { categoryId: 'cat-servicios', fixedMonthlyId: 'fx-agua' }),
    ]);
    // Primero el del mismo mes; luego los vecinos.
    expect(ids(candidates)).toEqual(['luz-diciembre', 'enero', 'noviembre']);
  });

  it('usa el mes contable del movimiento (un pago adelantado de diciembre cuenta)', () => {
    const adelantado = txn('adelantado', {
      categoryId: 'cat-servicios',
      date: onDay('2026-11-30'),
      periodMonth: '2026-12',
    });
    expect(ids(fixedLinkCandidates(luz, [adelantado]))).toEqual(['adelantado']);
  });

  it('un fijo de gasto solo se enlaza con gastos (no con ingresos, transferencias ni abonos)', () => {
    const candidates = fixedLinkCandidates(luz, [
      txn('ingreso', { type: 'income', source: null, destination: accountRef('acc-1') }),
      txn('abono', { type: 'debt_payment', categoryId: null, destination: cardRef('tc-1') }),
      txn('gasto', { categoryId: 'cat-comidas' }),
    ]);
    expect(ids(candidates)).toEqual(['gasto']);
  });

  it('un fijo de abono solo se enlaza con abonos a SU deuda (no a otra)', () => {
    const cuota = makeFixed({
      id: 'fx-carro',
      month: '2026-12',
      payKind: 'debt_payment',
      debtTargetId: 'carro',
      budgetedAmount: 2_700_000,
    });
    const candidates = fixedLinkCandidates(cuota, [
      txn('gasto', { amount: 2_700_000 }),
      txn('abono-tarjeta', {
        type: 'debt_payment',
        categoryId: null,
        destination: cardRef('tc-1'),
        amount: 2_700_000,
      }),
      txn('abono-carro', {
        type: 'debt_payment',
        categoryId: null,
        destination: loanRef('carro'),
        amount: 2_000_000,
      }),
    ]);
    // Enlazar la cuota del carro con un abono a la tarjeta la mostraría pagada sin que el crédito baje.
    expect(ids(candidates)).toEqual(['abono-carro']);
  });

  it('primero la misma categoría y, dentro de cada grupo, el monto más parecido', () => {
    const candidates = fixedLinkCandidates(luz, [
      txn('otra-categoria-exacta', { categoryId: 'cat-comidas', amount: 230_000 }),
      txn('misma-lejos', { categoryId: 'cat-servicios', amount: 90_000 }),
      txn('misma-cerca', { categoryId: 'cat-servicios', amount: 228_000 }),
    ]);
    expect(ids(candidates)).toEqual(['misma-cerca', 'misma-lejos', 'otra-categoria-exacta']);
  });
});

describe('fixedLinkCandidates: cuentas en divisa', () => {
  const accounts = [
    { id: 'acc-pesos', foreignCurrency: null },
    { id: 'acc-usd', foreignCurrency: 'USD' },
  ];

  it('no ofrece un gasto que salió de una cuenta en divisa (los fijos se pagan en pesos)', () => {
    const candidates = fixedLinkCandidates(
      luz,
      [
        txn('desde-pesos', { source: accountRef('acc-pesos') }),
        txn('desde-usd', { source: accountRef('acc-usd') }),
      ],
      accounts,
    );
    expect(ids(candidates)).toEqual(['desde-pesos']);
  });

  it('sí ofrece un gasto con tarjeta, aunque se haya cobrado en divisa', () => {
    const candidates = fixedLinkCandidates(
      luz,
      [
        txn('con-tarjeta', {
          source: cardRef('card-1'),
          foreignCurrency: 'USD',
          foreignAmount: 12,
        }),
      ],
      accounts,
    );
    expect(ids(candidates)).toEqual(['con-tarjeta']);
  });
});

describe('fixedLinkError', () => {
  const pending = { status: 'pending' as const };
  const free = { fixedMonthlyId: null };

  it('deja enlazar un fijo sin pagar con un movimiento sin enlace', () => {
    expect(fixedLinkError(pending, free)).toBeNull();
    expect(fixedLinkError({ status: 'allocated' }, free)).toBeNull();
    expect(
      fixedLinkError(pending, free, { name: 'Bancolombia', foreignCurrency: null }),
    ).toBeNull();
  });

  it('rechaza un fijo que ya está pagado (lo pagó el auto-pago u otro dispositivo)', () => {
    expect(fixedLinkError({ status: 'paid' }, free)).toMatch(/ya está pagado/);
  });

  it('rechaza un movimiento que ya está enlazado a un fijo', () => {
    expect(fixedLinkError(pending, { fixedMonthlyId: 'fx-agua' })).toMatch(/ya está enlazado/);
  });

  it('rechaza si el fijo o el movimiento ya no existen', () => {
    expect(fixedLinkError(null, free)).toMatch(/fijo ya no existe/);
    expect(fixedLinkError(pending, null)).toMatch(/movimiento ya no existe/);
  });

  it('rechaza un movimiento que salió de una cuenta en divisa', () => {
    expect(fixedLinkError(pending, free, { name: 'Global66', foreignCurrency: 'USD' })).toMatch(
      /Global66, una cuenta en USD/,
    );
  });
});

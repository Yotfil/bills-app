import { describe, expect, it } from 'vitest';
import { mesUnpaidNote } from '../mesNote';
import { computeDisponible } from '../disponible';
import { accountRef, cardRef, makeAccount, makeFixed } from './fixtures';

// Etapa 3, PR 3: la tarjeta "Fijos del mes" dice qué parte de lo que falta por salir ya está descontada
// del disponible real. El disponible solo descuenta los fijos del mes EN CURSO que salen de cuentas (D16):
// no los que van con tarjeta ni los de otros meses, así que la nota de la maqueta ("Lo que falta ya está
// descontado de tu disponible") no siempre es cierta.
const MONTH = '2026-12';
const nequi = makeAccount({ id: 'nequi', cachedBalance: 1_000_000 });
const cdt = makeAccount({ id: 'cdt', cachedBalance: 9_000_000, savingsBucket: true });

const luz = makeFixed({
  id: 'luz',
  month: MONTH,
  budgetedAmount: 200_000,
  paymentMethod: accountRef('nequi'),
});
const netflix = makeFixed({
  id: 'netflix',
  month: MONTH,
  budgetedAmount: 50_000,
  paymentMethod: cardRef('tc'),
});

function note(monthFixeds = [luz], month = MONTH, currentMonth = MONTH) {
  return mesUnpaidNote({ monthFixeds, month, currentMonth, accounts: [nequi, cdt] });
}

describe('mesUnpaidNote', () => {
  it('todo lo que falta sale de cuentas: ya está descontado', () => {
    expect(note([luz])).toEqual({ kind: 'all_discounted' });
  });

  it('parte va con tarjeta: dice cuánto sale de cuentas (lo mismo que descuenta el disponible)', () => {
    const monthFixeds = [luz, netflix];
    const result = note(monthFixeds);
    expect(result).toEqual({ kind: 'partly_discounted', discounted: 200_000, hasCard: true });
    const disponible = computeDisponible({ accounts: [nequi, cdt], monthFixeds, month: MONTH });
    expect(disponible.committed).toBe(200_000);
  });

  it('todo va con tarjeta: no baja el disponible', () => {
    expect(note([netflix])).toEqual({ kind: 'card_only' });
  });

  it('en un mes que no es el actual no hay nota: el disponible solo descuenta el mes en curso', () => {
    const november = { ...luz, month: '2026-11' };
    expect(note([november], '2026-11', MONTH)).toBeNull();
    const january = { ...luz, month: '2027-01' };
    expect(note([january], '2027-01', MONTH)).toBeNull();
  });

  it('sin nada por pagar no hay nota: los pagados y los "no aplica" no cuentan', () => {
    expect(note([])).toBeNull();
    expect(
      note([
        { ...luz, status: 'paid', paidAmount: 200_000 },
        { ...netflix, notApplicable: true },
      ]),
    ).toBeNull();
  });

  it('un fijo que sale de una bolsa de ahorro no está descontado: la nota solo cuenta el resto', () => {
    const fromSavings = makeFixed({
      id: 'cdt-fijo',
      month: MONTH,
      budgetedAmount: 80_000,
      paymentMethod: accountRef('cdt'),
    });
    expect(note([luz, fromSavings])).toEqual({
      kind: 'partly_discounted',
      discounted: 200_000,
      hasCard: false,
    });
    // Si nada está descontado y tampoco va todo con tarjeta, no hay nada cierto que decir.
    expect(note([fromSavings])).toBeNull();
    expect(note([fromSavings, netflix])).toBeNull();
  });

  it('un fijo en $0 no cambia la nota', () => {
    const chatgpt = makeFixed({
      id: 'chatgpt',
      month: MONTH,
      budgetedAmount: 0,
      paymentMethod: cardRef('tc'),
    });
    expect(note([luz, chatgpt])).toEqual({ kind: 'all_discounted' });
  });

  it('un abono a deuda sale de una cuenta: está descontado como cualquier fijo', () => {
    const cuota = makeFixed({
      id: 'cuota',
      month: MONTH,
      budgetedAmount: 2_700_000,
      payKind: 'debt_payment',
      debtTargetId: 'loan-carro',
      paymentMethod: accountRef('nequi'),
    });
    expect(note([cuota, netflix])).toEqual({
      kind: 'partly_discounted',
      discounted: 2_700_000,
      hasCard: true,
    });
  });

  it('un fijo que consume de un presupuesto ("bolsa") cuenta en la nota', () => {
    const mama = makeFixed({
      id: 'mama',
      month: MONTH,
      budgetedAmount: 120_000,
      consumesBudget: true,
      paymentMethod: accountRef('nequi'),
    });
    expect(note([mama, netflix])).toEqual({
      kind: 'partly_discounted',
      discounted: 120_000,
      hasCard: true,
    });
  });

  it('ignora los fijos de otro mes que lleguen en la lista', () => {
    const november = { ...netflix, id: 'nov', month: '2026-11' };
    expect(note([luz, november])).toEqual({ kind: 'all_discounted' });
  });
});

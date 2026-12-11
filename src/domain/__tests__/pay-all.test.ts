import { describe, expect, it } from 'vitest';
import { payAllCandidates, payAllItemProblem } from '../payAll';
import { accountRef, cardRef, makeAccount, makeCard, makeFixed, makeLoan } from './fixtures';

// Etapa 3, D20: "Pagar los del mes" premarca los fijos del mes sin pagar que paga el dueño (no los que se
// cobran solos ni los "no aplica"), ordenados por día y nombre.
const MONTH = '2026-12';

describe('payAllCandidates', () => {
  const fixeds = [
    makeFixed({ id: 'luz', month: MONTH, name: 'Luz' }),
    makeFixed({ id: 'agua', month: MONTH, name: 'Agua' }),
    makeFixed({ id: 'viejo', month: MONTH, name: 'Gas', status: 'allocated' }),
    makeFixed({ id: 'netflix', month: MONTH, name: 'Netflix', autoPayDay: 8 }),
    makeFixed({ id: 'pagado', month: MONTH, name: 'Arriendo', status: 'paid' }),
    makeFixed({ id: 'na', month: MONTH, name: 'Teatro', notApplicable: true }),
    makeFixed({ id: 'nov', month: '2026-11', name: 'Internet' }),
  ];

  it('solo los sin pagar del mes que paga el dueño, por nombre', () => {
    expect(payAllCandidates(fixeds, MONTH).map((f) => f.id)).toEqual(['agua', 'viejo', 'luz']);
  });

  it('ordena primero por día (los sin día al final) y luego por nombre', () => {
    const days: Record<string, number> = { luz: 5, viejo: 2 };
    const ordered = payAllCandidates(fixeds, MONTH, (f) => days[f.id] ?? null);
    expect(ordered.map((f) => f.id)).toEqual(['viejo', 'luz', 'agua']);
  });

  it('a igual día, por nombre', () => {
    const days: Record<string, number> = { luz: 5, agua: 5, viejo: 9 };
    const ordered = payAllCandidates(fixeds, MONTH, (f) => days[f.id] ?? null);
    expect(ordered.map((f) => f.id)).toEqual(['agua', 'luz', 'viejo']);
  });
});

describe('payAllItemProblem', () => {
  const ctx = {
    accounts: [
      makeAccount({ id: 'nequi' }),
      makeAccount({ id: 'usd', foreignCurrency: 'USD', foreignAmount: 10 }),
      makeAccount({ id: 'vieja', archived: true }),
    ],
    cards: [makeCard({ id: 'tc' })],
    loans: [makeLoan({ id: 'loan-1' })],
  };

  it('un fijo que sale de una cuenta en pesos o de una tarjeta se puede pagar', () => {
    expect(
      payAllItemProblem(makeFixed({ paymentMethod: accountRef('nequi') }), 230_000, ctx),
    ).toBeNull();
    expect(payAllItemProblem(makeFixed({ paymentMethod: cardRef('tc') }), 230_000, ctx)).toBeNull();
  });

  it('se juzga con el monto escrito: un fijo en $0 se puede pagar si se le escribe un monto', () => {
    const enCero = makeFixed({ budgetedAmount: 0, paymentMethod: accountRef('nequi') });
    expect(payAllItemProblem(enCero, 0, ctx)).toBe('zero_amount');
    expect(payAllItemProblem(enCero, 50_000, ctx)).toBeNull();
  });

  it('un monto negativo, con decimales o vacío tiene su propio motivo (no es "$0")', () => {
    const luz = makeFixed({ paymentMethod: accountRef('nequi') });
    expect(payAllItemProblem(luz, -5_000, ctx)).toBe('invalid_amount');
    expect(payAllItemProblem(luz, 1.5, ctx)).toBe('invalid_amount');
    expect(payAllItemProblem(luz, Number.NaN, ctx)).toBe('invalid_amount');
  });

  it('no se puede pagar desde una cuenta en divisa, archivada o que no existe', () => {
    expect(payAllItemProblem(makeFixed({ paymentMethod: accountRef('usd') }), 1_000, ctx)).toBe(
      'payment_method_foreign',
    );
    expect(payAllItemProblem(makeFixed({ paymentMethod: accountRef('vieja') }), 1_000, ctx)).toBe(
      'payment_method_unavailable',
    );
    expect(payAllItemProblem(makeFixed({ paymentMethod: accountRef('nadie') }), 1_000, ctx)).toBe(
      'payment_method_unavailable',
    );
  });

  it('un abono necesita su deuda y salir de una cuenta', () => {
    const cuota = makeFixed({
      payKind: 'debt_payment',
      debtTargetId: 'loan-1',
      paymentMethod: accountRef('nequi'),
    });
    expect(payAllItemProblem(cuota, 500_000, ctx)).toBeNull();
    expect(payAllItemProblem({ ...cuota, debtTargetId: 'borrado' }, 500_000, ctx)).toBe(
      'debt_target_unavailable',
    );
    expect(payAllItemProblem({ ...cuota, paymentMethod: cardRef('tc') }, 500_000, ctx)).toBe(
      'debt_payment_from_card',
    );
  });
});

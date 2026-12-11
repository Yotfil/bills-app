import { describe, expect, it } from 'vitest';
import { isUnpaidFixed, mesTotals, unpaidFromPastMonths } from '../mesFixeds';
import { makeFixed } from './fixtures';

// Etapa 3, D16 y D21: sin "Destinado" un fijo del mes está pagado o sin pagar; "este mes no aplica" queda
// aparte. Un documento viejo en 'allocated' cuenta como sin pagar (T1).
describe('isUnpaidFixed', () => {
  it('pendiente y destinado viejo cuentan como sin pagar; pagado y "no aplica" no', () => {
    expect(isUnpaidFixed(makeFixed({ status: 'pending' }))).toBe(true);
    expect(isUnpaidFixed(makeFixed({ status: 'allocated' }))).toBe(true);
    expect(isUnpaidFixed(makeFixed({ status: 'paid' }))).toBe(false);
    expect(isUnpaidFixed(makeFixed({ status: 'pending', notApplicable: true }))).toBe(false);
  });
});

describe('mesTotals', () => {
  it('cuenta pagados, sin pagar y "no aplica"; lo que falta por salir usa el monto presupuestado', () => {
    const totals = mesTotals([
      makeFixed({ id: 'a', status: 'paid', budgetedAmount: 100_000, paidAmount: 90_000 }),
      makeFixed({ id: 'b', status: 'pending', budgetedAmount: 200_000 }),
      makeFixed({ id: 'c', status: 'allocated', budgetedAmount: 50_000 }),
      makeFixed({ id: 'd', status: 'pending', budgetedAmount: 70_000, notApplicable: true }),
    ]);
    expect(totals).toEqual({
      paidAmount: 90_000,
      unpaidAmount: 250_000,
      counts: { paid: 1, unpaid: 2, notApplicable: 1, total: 3 },
    });
  });

  it('un pagado sin monto real guardado suma su monto presupuestado', () => {
    const totals = mesTotals([
      makeFixed({ status: 'paid', budgetedAmount: 80_000, paidAmount: null }),
    ]);
    expect(totals.paidAmount).toBe(80_000);
  });

  it('un pagado que antes se marcó "no aplica" cuenta como pagado', () => {
    // Pagarlo apaga la marca en la base (paidFields), pero el cálculo no debe depender de eso.
    const totals = mesTotals([
      makeFixed({
        status: 'paid',
        budgetedAmount: 10_000,
        paidAmount: 10_000,
        notApplicable: true,
      }),
    ]);
    expect(totals.counts).toEqual({ paid: 1, unpaid: 0, notApplicable: 0, total: 1 });
  });

  it('sin fijos todo da cero', () => {
    expect(mesTotals([])).toEqual({
      paidAmount: 0,
      unpaidAmount: 0,
      counts: { paid: 0, unpaid: 0, notApplicable: 0, total: 0 },
    });
  });
});

describe('unpaidFromPastMonths', () => {
  it('devuelve los sin pagar de meses anteriores, del más viejo al más nuevo y por nombre', () => {
    const fixeds = [
      makeFixed({ id: 'nov-agua', month: '2026-11', name: 'Agua', status: 'pending' }),
      makeFixed({ id: 'oct-luz', month: '2026-10', name: 'Luz', status: 'allocated' }),
      makeFixed({ id: 'nov-arriendo', month: '2026-11', name: 'Arriendo', status: 'pending' }),
      makeFixed({ id: 'nov-gas', month: '2026-11', name: 'Gas', status: 'paid' }),
      makeFixed({ id: 'nov-celu', month: '2026-11', name: 'Celular', notApplicable: true }),
      makeFixed({ id: 'dic-luz', month: '2026-12', name: 'Luz', status: 'pending' }),
      makeFixed({ id: 'ene-luz', month: '2027-01', name: 'Luz', status: 'pending' }),
    ];
    expect(unpaidFromPastMonths(fixeds, '2026-12').map((f) => f.id)).toEqual([
      'oct-luz',
      'nov-agua',
      'nov-arriendo',
    ]);
  });

  it('sin meses pasados sin pagar devuelve una lista vacía', () => {
    expect(unpaidFromPastMonths([makeFixed({ month: '2026-12' })], '2026-12')).toEqual([]);
  });
});

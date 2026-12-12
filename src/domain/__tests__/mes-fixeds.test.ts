import { describe, expect, it } from 'vitest';
import {
  fixedDay,
  groupMesFixeds,
  isAutoPay,
  isUnpaidFixed,
  mesTotals,
  unpaidCountByMonth,
  unpaidFromPastMonths,
} from '../mesFixeds';
import { makeFixed } from './fixtures';

// Etapa 3, D16 y D21: sin "Destinado" un fijo del mes está pagado o sin pagar; "este mes no aplica" queda
// aparte. Un documento viejo en 'allocated' llega como pendiente: lo traduce el converter (T1).
describe('isUnpaidFixed', () => {
  it('pendiente cuenta como sin pagar; pagado y "no aplica" no', () => {
    expect(isUnpaidFixed(makeFixed({ status: 'pending' }))).toBe(true);
    expect(isUnpaidFixed(makeFixed({ status: 'paid' }))).toBe(false);
    expect(isUnpaidFixed(makeFixed({ status: 'pending', notApplicable: true }))).toBe(false);
  });
});

describe('mesTotals', () => {
  it('cuenta pagados, sin pagar y "no aplica"; lo que falta por salir usa el monto presupuestado', () => {
    const totals = mesTotals([
      makeFixed({ id: 'a', status: 'paid', budgetedAmount: 100_000, paidAmount: 90_000 }),
      makeFixed({ id: 'b', status: 'pending', budgetedAmount: 200_000 }),
      makeFixed({ id: 'c', status: 'pending', budgetedAmount: 50_000 }),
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
      makeFixed({ id: 'oct-luz', month: '2026-10', name: 'Luz', status: 'pending' }),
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

// Etapa 3, PR 3 (D21): la vista Fijos de Mes agrupa por quién paga y ordena por día.
describe('isAutoPay y fixedDay', () => {
  it('un fijo con día de cobro se cobra solo y ese es su día; sin él, lo paga el dueño y no tiene día', () => {
    const auto = makeFixed({ autoPayDay: 19 });
    const manual = makeFixed({ autoPayDay: null });
    const old = makeFixed(); // documentos sin el campo
    expect(isAutoPay(auto)).toBe(true);
    expect(fixedDay(auto)).toBe(19);
    expect(isAutoPay(manual)).toBe(false);
    expect(fixedDay(manual)).toBeNull();
    expect(isAutoPay(old)).toBe(false);
    expect(fixedDay(old)).toBeNull();
  });
});

describe('groupMesFixeds', () => {
  it('separa los que pagas tú, los que se cobran solos, los que no aplican y los pagados', () => {
    const groups = groupMesFixeds([
      makeFixed({ id: 'luz', name: 'Luz' }),
      makeFixed({ id: 'netflix', name: 'Netflix', autoPayDay: 19 }),
      makeFixed({ id: 'gas', name: 'Gas', notApplicable: true }),
      makeFixed({ id: 'agua', name: 'Agua', status: 'paid', paidAmount: 45_000 }),
    ]);
    expect(groups.manual.map((f) => f.id)).toEqual(['luz']);
    expect(groups.auto.map((f) => f.id)).toEqual(['netflix']);
    expect(groups.notApplicable.map((f) => f.id)).toEqual(['gas']);
    expect(groups.paid.map((f) => f.id)).toEqual(['agua']);
  });

  it('ordena cada grupo por día y, a igual día o sin día, por nombre', () => {
    const groups = groupMesFixeds([
      makeFixed({ id: 'cursor', name: 'Cursor', autoPayDay: 24 }),
      makeFixed({ id: 'netflix', name: 'Netflix', autoPayDay: 19 }),
      makeFixed({ id: 'claude', name: 'Claude', autoPayDay: 19 }),
      makeFixed({ id: 'luz', name: 'Luz' }),
      makeFixed({ id: 'agua', name: 'Agua' }),
      makeFixed({ id: 'p-sin-dia', name: 'Arriendo', status: 'paid' }),
      makeFixed({ id: 'p-dia-10', name: 'Internet', status: 'paid', autoPayDay: 10 }),
    ]);
    expect(groups.auto.map((f) => f.id)).toEqual(['claude', 'netflix', 'cursor']);
    expect(groups.manual.map((f) => f.id)).toEqual(['agua', 'luz']);
    // Un fijo sin día va después de los que tienen.
    expect(groups.paid.map((f) => f.id)).toEqual(['p-dia-10', 'p-sin-dia']);
  });

  it('un pagado es pagado aunque conserve la marca "no aplica" o se cobre solo', () => {
    const groups = groupMesFixeds([
      makeFixed({ id: 'a', status: 'paid', notApplicable: true }),
      makeFixed({ id: 'b', status: 'paid', autoPayDay: 5 }),
    ]);
    expect(groups.paid.map((f) => f.id)).toEqual(['b', 'a']);
    expect(groups.notApplicable).toEqual([]);
    expect(groups.auto).toEqual([]);
  });

  it('un fijo que se cobra solo y no aplica este mes va con los que no aplican', () => {
    const groups = groupMesFixeds([makeFixed({ id: 'a', autoPayDay: 5, notApplicable: true })]);
    expect(groups.notApplicable.map((f) => f.id)).toEqual(['a']);
    expect(groups.auto).toEqual([]);
  });

  it('sin fijos, todos los grupos quedan vacíos', () => {
    expect(groupMesFixeds([])).toEqual({ manual: [], auto: [], notApplicable: [], paid: [] });
  });
});

describe('unpaidCountByMonth', () => {
  it('cuenta los fijos por mes, del mes más reciente al más viejo', () => {
    const unpaid = [
      makeFixed({ id: 'oct-luz', month: '2026-10' }),
      makeFixed({ id: 'nov-agua', month: '2026-11' }),
      makeFixed({ id: 'nov-arriendo', month: '2026-11' }),
    ];
    expect(unpaidCountByMonth(unpaid)).toEqual([
      { month: '2026-11', count: 2 },
      { month: '2026-10', count: 1 },
    ]);
  });

  it('sin fijos devuelve una lista vacía', () => {
    expect(unpaidCountByMonth([])).toEqual([]);
  });
});

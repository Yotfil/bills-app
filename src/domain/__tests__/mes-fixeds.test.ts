import { describe, expect, it } from 'vitest';
import {
  budgetedTotal,
  countByMonth,
  fixedDay,
  fixedShownAmount,
  groupMesFixeds,
  isAutoPay,
  isUnpaidFixed,
  mesTotals,
  unpaidFromPastMonths,
  willAutoPay,
} from '../mesFixeds';
import { STUB_TS, makeFixed } from './fixtures';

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

  it('un fijo que consume de un presupuesto ("bolsa") cuenta como cualquier fijo', () => {
    // Decisión del dueño (2026-12-11): es un pago con cuenta y día (D22), así que suma en Mes.
    const totals = mesTotals([
      makeFixed({ id: 'luz', budgetedAmount: 200_000 }),
      makeFixed({ id: 'mama', budgetedAmount: 120_000, consumesBudget: true }),
    ]);
    expect(totals.unpaidAmount).toBe(320_000);
    expect(totals.counts.total).toBe(2);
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

  it('deja fuera los fijos en $0: no hay nada que pagar en ellos', () => {
    const fixeds = [
      makeFixed({ id: 'nov-chatgpt', month: '2026-11', name: 'ChatGPT Plus', budgetedAmount: 0 }),
      makeFixed({ id: 'nov-luz', month: '2026-11', name: 'Luz' }),
    ];
    expect(unpaidFromPastMonths(fixeds, '2026-12').map((f) => f.id)).toEqual(['nov-luz']);
  });

  it('sin meses pasados sin pagar devuelve una lista vacía', () => {
    expect(unpaidFromPastMonths([makeFixed({ month: '2026-12' })], '2026-12')).toEqual([]);
  });
});

// Etapa 3, PR 3 (D21): la vista Fijos de Mes agrupa por quién paga y ordena por día.
const MONTH = '2026-12';
const fx = (partial: Parameters<typeof makeFixed>[0]) => makeFixed({ month: MONTH, ...partial });

describe('isAutoPay y fixedDay', () => {
  it('un fijo con día de cobro se cobra solo y ese es su día; sin él, lo paga el dueño y no tiene día', () => {
    const auto = fx({ autoPayDay: 19 });
    const manual = fx({ autoPayDay: null });
    const old = fx({}); // documentos sin el campo
    expect(isAutoPay(auto)).toBe(true);
    expect(fixedDay(auto)).toBe(19);
    expect(isAutoPay(manual)).toBe(false);
    expect(fixedDay(manual)).toBeNull();
    expect(isAutoPay(old)).toBe(false);
    expect(fixedDay(old)).toBeNull();
  });

  it('en un mes corto el día es el último del mes, como lo fecha el auto-pago', () => {
    expect(fixedDay(makeFixed({ month: '2027-02', autoPayDay: 31 }))).toBe(28);
    expect(fixedDay(makeFixed({ month: '2028-02', autoPayDay: 31 }))).toBe(29); // bisiesto
    expect(fixedDay(makeFixed({ month: '2027-04', autoPayDay: 31 }))).toBe(30);
    expect(fixedDay(makeFixed({ month: '2027-01', autoPayDay: 31 }))).toBe(31);
  });
});

describe('willAutoPay', () => {
  it('un fijo sin pagar con día de cobro, del mes en curso o de uno futuro, se va a cobrar solo', () => {
    expect(willAutoPay(fx({ autoPayDay: 19 }), MONTH)).toBe(true);
    expect(willAutoPay(makeFixed({ month: '2027-01', autoPayDay: 19 }), MONTH)).toBe(true);
  });

  it('sin día de cobro no se cobra solo', () => {
    expect(willAutoPay(fx({}), MONTH)).toBe(false);
  });

  it('si ya se auto-pagó y se deshizo el pago, no se vuelve a cobrar solo', () => {
    // `autoPaidAt` sobrevive a "Deshacer pago": el auto-pago no lo repite (§5.3).
    expect(willAutoPay(fx({ autoPayDay: 5, autoPaidAt: STUB_TS }), MONTH)).toBe(false);
  });

  it('el de un mes pasado ya no se cobra solo: el auto-pago solo mira el mes en curso', () => {
    expect(willAutoPay(makeFixed({ month: '2026-11', autoPayDay: 28 }), MONTH)).toBe(false);
  });

  it('pagado o "no aplica" no queda nada por cobrar', () => {
    expect(willAutoPay(fx({ autoPayDay: 5, status: 'paid' }), MONTH)).toBe(false);
    expect(willAutoPay(fx({ autoPayDay: 5, notApplicable: true }), MONTH)).toBe(false);
  });
});

describe('groupMesFixeds', () => {
  it('separa los que pagas tú, los que se cobran solos, los que no aplican y los pagados', () => {
    const groups = groupMesFixeds(
      [
        fx({ id: 'luz', name: 'Luz' }),
        fx({ id: 'netflix', name: 'Netflix', autoPayDay: 19 }),
        fx({ id: 'gas', name: 'Gas', notApplicable: true }),
        fx({ id: 'agua', name: 'Agua', status: 'paid', paidAmount: 45_000 }),
      ],
      MONTH,
    );
    expect(groups.manual.map((f) => f.id)).toEqual(['luz']);
    expect(groups.auto.map((f) => f.id)).toEqual(['netflix']);
    expect(groups.notApplicable.map((f) => f.id)).toEqual(['gas']);
    expect(groups.paid.map((f) => f.id)).toEqual(['agua']);
  });

  it('ordena cada grupo por día y, a igual día o sin día, por nombre', () => {
    const groups = groupMesFixeds(
      [
        fx({ id: 'cursor', name: 'Cursor', autoPayDay: 24 }),
        fx({ id: 'netflix', name: 'Netflix', autoPayDay: 19 }),
        fx({ id: 'claude', name: 'Claude', autoPayDay: 19 }),
        fx({ id: 'luz', name: 'Luz' }),
        fx({ id: 'agua', name: 'Agua' }),
        fx({ id: 'p-sin-dia', name: 'Arriendo', status: 'paid' }),
        fx({ id: 'p-dia-10', name: 'Internet', status: 'paid', autoPayDay: 10 }),
        fx({ id: 'na-zeta', name: 'Zeta', notApplicable: true }),
        fx({ id: 'na-alfa', name: 'Alfa', notApplicable: true }),
        fx({ id: 'na-dia-3', name: 'Yoga', notApplicable: true, autoPayDay: 3 }),
      ],
      MONTH,
    );
    expect(groups.auto.map((f) => f.id)).toEqual(['claude', 'netflix', 'cursor']);
    expect(groups.manual.map((f) => f.id)).toEqual(['agua', 'luz']);
    // Un fijo sin día va después de los que tienen.
    expect(groups.paid.map((f) => f.id)).toEqual(['p-dia-10', 'p-sin-dia']);
    expect(groups.notApplicable.map((f) => f.id)).toEqual(['na-dia-3', 'na-alfa', 'na-zeta']);
  });

  it('un pagado es pagado aunque conserve la marca "no aplica" o se cobre solo', () => {
    const groups = groupMesFixeds(
      [
        fx({ id: 'a', status: 'paid', notApplicable: true }),
        fx({ id: 'b', status: 'paid', autoPayDay: 5 }),
      ],
      MONTH,
    );
    expect(groups.paid.map((f) => f.id)).toEqual(['b', 'a']);
    expect(groups.notApplicable).toEqual([]);
    expect(groups.auto).toEqual([]);
  });

  it('un fijo que se cobra solo y no aplica este mes va con los que no aplican', () => {
    const groups = groupMesFixeds([fx({ id: 'a', autoPayDay: 5, notApplicable: true })], MONTH);
    expect(groups.notApplicable.map((f) => f.id)).toEqual(['a']);
    expect(groups.auto).toEqual([]);
  });

  it('un fijo con día de cobro que ya no se va a cobrar solo lo paga el dueño', () => {
    // El auto-pago lo pagó y el dueño deshizo el pago: `autoPaidAt` impide que se repita.
    const reverted = fx({ id: 'netflix', name: 'Netflix', autoPayDay: 5, autoPaidAt: STUB_TS });
    const groups = groupMesFixeds([reverted, fx({ id: 'cursor', autoPayDay: 24 })], MONTH);
    expect(groups.manual.map((f) => f.id)).toEqual(['netflix']);
    expect(groups.auto.map((f) => f.id)).toEqual(['cursor']);
  });

  it('en un mes pasado, lo que quedó sin pagar lo paga el dueño aunque tenga día de cobro', () => {
    const november = [
      makeFixed({ id: 'nov-netflix', month: '2026-11', autoPayDay: 28 }),
      makeFixed({ id: 'nov-luz', month: '2026-11' }),
    ];
    const groups = groupMesFixeds(november, MONTH);
    expect(groups.manual.map((f) => f.id).sort()).toEqual(['nov-luz', 'nov-netflix']);
    expect(groups.auto).toEqual([]);
  });

  it('sin fijos, todos los grupos quedan vacíos', () => {
    expect(groupMesFixeds([], MONTH)).toEqual({
      manual: [],
      auto: [],
      notApplicable: [],
      paid: [],
    });
  });
});

describe('countByMonth', () => {
  it('cuenta los fijos por mes, del mes más reciente al más viejo', () => {
    const unpaid = [
      makeFixed({ id: 'oct-luz', month: '2026-10' }),
      makeFixed({ id: 'nov-agua', month: '2026-11' }),
      makeFixed({ id: 'nov-arriendo', month: '2026-11' }),
    ];
    expect(countByMonth(unpaid)).toEqual([
      { month: '2026-11', count: 2 },
      { month: '2026-10', count: 1 },
    ]);
  });

  it('sin fijos devuelve una lista vacía', () => {
    expect(countByMonth([])).toEqual([]);
  });
});

describe('budgetedTotal y fixedShownAmount', () => {
  it('budgetedTotal suma el monto presupuestado de la lista', () => {
    expect(budgetedTotal([fx({ budgetedAmount: 200_000 }), fx({ budgetedAmount: 45_000 })])).toBe(
      245_000,
    );
    expect(budgetedTotal([])).toBe(0);
  });

  it('fixedShownAmount: un pagado muestra lo que de verdad se pagó; uno sin pagar, lo presupuestado', () => {
    expect(fixedShownAmount(fx({ budgetedAmount: 230_000 }))).toBe(230_000);
    expect(
      fixedShownAmount(fx({ budgetedAmount: 230_000, status: 'paid', paidAmount: 215_000 })),
    ).toBe(215_000);
    // Pagado sin monto real guardado (datos viejos): lo presupuestado.
    expect(fixedShownAmount(fx({ budgetedAmount: 230_000, status: 'paid' }))).toBe(230_000);
    // Un monto real que quedó de un pago deshecho no se muestra en un fijo sin pagar.
    expect(fixedShownAmount(fx({ budgetedAmount: 230_000, paidAmount: 215_000 }))).toBe(230_000);
  });
});

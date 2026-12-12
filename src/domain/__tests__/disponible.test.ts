import { describe, expect, it } from 'vitest';
import { committedFromAccounts, computeDisponible, missingMonthFixeds } from '../disponible';
import { accountRef, cardRef, makeAccount, makeFixed, makeTemplate } from './fixtures';

// Etapa 3, D16, D17 y D31: disponible real = Σ saldos de las cuentas de uso en pesos − los fijos del mes
// en curso sin pagar que salen de esas cuentas. Sin "Destinado": lo no pagado se descuenta solo.
const MONTH = '2026-12';

const nequi = makeAccount({ id: 'nequi', cachedBalance: 1_000_000 });
const ahorros = makeAccount({ id: 'ahorros', cachedBalance: 500_000 });
const cdt = makeAccount({ id: 'cdt', cachedBalance: 9_000_000, savingsBucket: true });
const global66 = makeAccount({
  id: 'global66',
  cachedBalance: 4_000_000,
  foreignCurrency: 'USD',
  foreignAmount: 1_000,
});

describe('computeDisponible', () => {
  it('un fijo pendiente que sale de una cuenta descuenta; uno pagado no', () => {
    const result = computeDisponible({
      accounts: [nequi, ahorros],
      monthFixeds: [
        makeFixed({
          id: 'luz',
          month: MONTH,
          budgetedAmount: 200_000,
          paymentMethod: accountRef('nequi'),
        }),
        makeFixed({
          id: 'agua',
          month: MONTH,
          budgetedAmount: 50_000,
          status: 'paid',
          paidAmount: 50_000,
          paymentMethod: accountRef('nequi'),
        }),
      ],
      month: MONTH,
    });
    expect(result).toEqual({
      inAccounts: 1_500_000,
      committed: 200_000,
      total: 1_300_000,
      shortfall: 0,
      fixedsGenerated: true,
    });
  });

  it('un fijo que se cobra solo y aún no se ha cobrado también descuenta (D16)', () => {
    const result = computeDisponible({
      accounts: [nequi],
      monthFixeds: [
        makeFixed({
          id: 'netflix',
          month: MONTH,
          budgetedAmount: 50_000,
          autoPayDay: 20,
          paymentMethod: accountRef('nequi'),
        }),
      ],
      month: MONTH,
    });
    expect(result.committed).toBe(50_000);
    expect(result.total).toBe(950_000);
  });

  it('no descuentan: los que se pagan con tarjeta, los "no aplica" ni los de otro mes', () => {
    const result = computeDisponible({
      accounts: [nequi],
      monthFixeds: [
        makeFixed({
          id: 'tc',
          month: MONTH,
          budgetedAmount: 100_000,
          paymentMethod: cardRef('tc'),
        }),
        makeFixed({
          id: 'na',
          month: MONTH,
          budgetedAmount: 100_000,
          notApplicable: true,
          paymentMethod: accountRef('nequi'),
        }),
        makeFixed({
          id: 'nov',
          month: '2026-11',
          budgetedAmount: 100_000,
          paymentMethod: accountRef('nequi'),
        }),
      ],
      month: MONTH,
    });
    expect(result.committed).toBe(0);
    expect(result.total).toBe(1_000_000);
  });

  it('un abono a deuda que sale de una cuenta descuenta', () => {
    const result = computeDisponible({
      accounts: [nequi],
      monthFixeds: [
        makeFixed({
          id: 'cuota',
          month: MONTH,
          payKind: 'debt_payment',
          debtTargetId: 'loan-1',
          budgetedAmount: 300_000,
          paymentMethod: accountRef('nequi'),
        }),
      ],
      month: MONTH,
    });
    expect(result.committed).toBe(300_000);
  });

  it('las bolsas de ahorro, las cuentas en dólares y las archivadas no suman (D17)', () => {
    const archivada = makeAccount({ id: 'vieja', cachedBalance: 300_000, archived: true });
    const result = computeDisponible({
      accounts: [nequi, cdt, global66, archivada],
      monthFixeds: [],
      month: MONTH,
    });
    expect(result.inAccounts).toBe(1_000_000);
  });

  it('un fijo que sale de una bolsa de ahorro o de una cuenta en dólares no descuenta: su plata no está en la suma', () => {
    const result = computeDisponible({
      accounts: [nequi, cdt, global66],
      monthFixeds: [
        makeFixed({
          id: 'a',
          month: MONTH,
          budgetedAmount: 100_000,
          paymentMethod: accountRef('cdt'),
        }),
        makeFixed({
          id: 'b',
          month: MONTH,
          budgetedAmount: 100_000,
          paymentMethod: accountRef('global66'),
        }),
      ],
      month: MONTH,
    });
    expect(result.committed).toBe(0);
  });

  it('un fijo de una cuenta archivada o que ya no existe sí descuenta: esa plata igual tiene que salir', () => {
    const archivada = makeAccount({ id: 'vieja', cachedBalance: 300_000, archived: true });
    const result = computeDisponible({
      accounts: [nequi, archivada],
      monthFixeds: [
        makeFixed({
          id: 'a',
          month: MONTH,
          budgetedAmount: 100_000,
          paymentMethod: accountRef('vieja'),
        }),
        makeFixed({
          id: 'b',
          month: MONTH,
          budgetedAmount: 50_000,
          paymentMethod: accountRef('borrada'),
        }),
      ],
      month: MONTH,
    });
    expect(result.committed).toBe(150_000);
  });

  it('disponible negativo: devuelve cuánto falta para cubrir los fijos (D31)', () => {
    const result = computeDisponible({
      accounts: [nequi],
      monthFixeds: [
        makeFixed({
          id: 'arriendo',
          month: MONTH,
          budgetedAmount: 1_650_000,
          paymentMethod: accountRef('nequi'),
        }),
      ],
      month: MONTH,
    });
    expect(result.total).toBe(-650_000);
    expect(result.shortfall).toBe(650_000);
  });

  // D31: "Te faltan $X" es cuánto tiene que entrar para cubrir los fijos sin pagar. Con una cuenta en
  // negativo eso incluye el sobregiro: el fijo no se puede pagar sin antes tapar el hueco.
  it('con una cuenta en negativo y fijos sin pagar, lo que falta incluye el sobregiro (D31)', () => {
    const sobregirada = makeAccount({ id: 'sobregirada', cachedBalance: -500_000 });
    const result = computeDisponible({
      accounts: [sobregirada],
      monthFixeds: [
        makeFixed({
          id: 'agua',
          month: MONTH,
          budgetedAmount: 10_000,
          paymentMethod: accountRef('sobregirada'),
        }),
      ],
      month: MONTH,
    });
    expect(result.total).toBe(-510_000);
    expect(result.shortfall).toBe(510_000);
  });

  it('sin fijos por pagar no falta nada para cubrirlos, aunque las cuentas estén en negativo (D31)', () => {
    const sobregirada = makeAccount({ id: 'sobregirada', cachedBalance: -80_000 });
    const result = computeDisponible({
      accounts: [sobregirada],
      monthFixeds: [
        makeFixed({
          id: 'luz',
          month: MONTH,
          status: 'paid',
          paidAmount: 230_000,
          paymentMethod: accountRef('sobregirada'),
        }),
      ],
      month: MONTH,
    });
    expect(result.total).toBe(-80_000);
    expect(result.shortfall).toBe(0);
  });

  it('distingue un mes sin fijos generados de un mes con todo pagado (D31)', () => {
    const sinGenerar = computeDisponible({ accounts: [nequi], monthFixeds: [], month: MONTH });
    expect(sinGenerar.fixedsGenerated).toBe(false);
    expect(sinGenerar.committed).toBe(0);

    // Solo hay fijos de otro mes: el mes en curso tampoco está generado.
    const soloOtroMes = computeDisponible({
      accounts: [nequi],
      monthFixeds: [makeFixed({ month: '2026-11' })],
      month: MONTH,
    });
    expect(soloOtroMes.fixedsGenerated).toBe(false);

    const todoPagado = computeDisponible({
      accounts: [nequi],
      monthFixeds: [makeFixed({ month: MONTH, status: 'paid', paidAmount: 230_000 })],
      month: MONTH,
    });
    expect(todoPagado.fixedsGenerated).toBe(true);
    expect(todoPagado.committed).toBe(0);
  });
});

describe('committedFromAccounts', () => {
  it('da lo mismo que el comprometido de computeDisponible con los mismos datos', () => {
    const accounts = [nequi, cdt];
    const monthFixeds = [
      makeFixed({
        id: 'luz',
        month: MONTH,
        budgetedAmount: 200_000,
        paymentMethod: accountRef('nequi'),
      }),
      makeFixed({ id: 'tc', month: MONTH, budgetedAmount: 100_000, paymentMethod: cardRef('tc') }),
      makeFixed({
        id: 'cdt',
        month: MONTH,
        budgetedAmount: 70_000,
        paymentMethod: accountRef('cdt'),
      }),
    ];
    const committed = committedFromAccounts(monthFixeds, MONTH, accounts);
    expect(committed).toBe(200_000);
    expect(committed).toBe(computeDisponible({ accounts, monthFixeds, month: MONTH }).committed);
  });
});

describe('missingMonthFixeds', () => {
  // "Aún no se generan los fijos de <mes>" (D31): solo si el mes en curso no tiene fijos y SÍ hay
  // plantillas activas que los generarían. Sin plantillas no hay nada que generar.
  const sinFijos = computeDisponible({ accounts: [nequi], monthFixeds: [], month: MONTH });
  const conFijos = computeDisponible({
    accounts: [nequi],
    monthFixeds: [makeFixed({ month: MONTH, paymentMethod: accountRef('nequi') })],
    month: MONTH,
  });

  it('avisa si el mes no tiene fijos y hay plantillas activas', () => {
    expect(missingMonthFixeds(sinFijos, [makeTemplate()])).toBe(true);
  });

  it('no avisa si el mes ya tiene sus fijos', () => {
    expect(missingMonthFixeds(conFijos, [makeTemplate()])).toBe(false);
  });

  it('no avisa sin plantillas, ni si todas están inactivas o archivadas', () => {
    expect(missingMonthFixeds(sinFijos, [])).toBe(false);
    expect(
      missingMonthFixeds(sinFijos, [
        makeTemplate({ id: 'inactiva', active: false }),
        makeTemplate({ id: 'archivada', archived: true }),
      ]),
    ).toBe(false);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { payLinkedCuota } from './cuotaService';
import { accountRef, makeFixed, makeLoan } from '../domain/__tests__/fixtures';

// "Pagar cuota" en 1 toque desde Tarjetas y Créditos (§5.5, §5.6). Causa B del plan de la Etapa 2:
// la cuota usa el medio guardado en el fijo, que podía ser una cuenta en dólares. `payFixed` lo
// rechaza con aviso (ver su test de integración).
const repo = vi.hoisted(() => ({
  generateFixedMonthly: vi.fn(),
  listFixedMonthlyForMonth: vi.fn(),
  payFixed: vi.fn(),
}));
vi.mock('./fixedMonthlyRepository', () => ({
  generateFixedMonthly: repo.generateFixedMonthly,
  listFixedMonthlyForMonth: repo.listFixedMonthlyForMonth,
  payFixed: repo.payFixed,
  syncMonthlyAmount: vi.fn(),
}));
vi.mock('./crud', () => ({ listAll: vi.fn() }));
vi.mock('./collections', () => ({ fixedTemplatesCol: vi.fn() }));
vi.mock('./loanRepository', () => ({ updateLoan: vi.fn() }));

const cuotaDesde = (accountId: string) =>
  makeFixed({
    id: 'cuota-carro',
    payKind: 'debt_payment',
    debtTargetId: 'carro',
    budgetedAmount: 2_700_000,
    paymentMethod: accountRef(accountId),
    status: 'pending',
  });

beforeEach(() => {
  vi.clearAllMocks();
  repo.generateFixedMonthly.mockResolvedValue(undefined);
  repo.payFixed.mockResolvedValue(undefined);
});

describe('payLinkedCuota', () => {
  it('paga la cuota desde su cuenta en pesos', async () => {
    repo.listFixedMonthlyForMonth.mockResolvedValue([cuotaDesde('cop-1')]);

    await payLinkedCuota('u1', { kind: 'loan', id: 'carro' }, '2026-12');

    expect(repo.payFixed).toHaveBeenCalledTimes(1);
  });

  it('una cuota ya pagada no se vuelve a pagar', async () => {
    repo.listFixedMonthlyForMonth.mockResolvedValue([
      { ...cuotaDesde('usd-1'), status: 'paid' as const },
    ]);

    await payLinkedCuota('u1', { kind: 'loan', id: 'carro' }, '2026-12');

    expect(repo.payFixed).not.toHaveBeenCalled();
  });

  // Generar el mes necesita conexión (Etapa 2, PR 3): con la cuota ya generada, pagarla no la pide.
  it('si la cuota del mes ya existe, la paga sin generar el mes', async () => {
    repo.listFixedMonthlyForMonth.mockResolvedValue([cuotaDesde('cop-1')]);

    await payLinkedCuota('u1', { kind: 'loan', id: 'carro' }, '2026-12');

    expect(repo.generateFixedMonthly).not.toHaveBeenCalled();
    expect(repo.payFixed).toHaveBeenCalledTimes(1);
  });

  it('si la cuota del mes aún no existe, genera el mes y la paga', async () => {
    repo.listFixedMonthlyForMonth
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([cuotaDesde('cop-1')]);

    await payLinkedCuota('u1', { kind: 'loan', id: 'carro' }, '2026-12');

    expect(repo.generateFixedMonthly).toHaveBeenCalledWith('u1', '2026-12');
    expect(repo.payFixed).toHaveBeenCalledTimes(1);
  });
});

// Etapa 2, PR 9 (D1): "Pagar cuota" de un crédito en un toque usa el mismo cálculo que el modal: los
// intereses (saldo × tasa / 12) y el seguro van en el abono y el crédito baja solo el capital.
describe('payLinkedCuota — intereses y seguro del crédito', () => {
  it('con el crédito, paga la cuota con sus intereses y seguro', async () => {
    repo.listFixedMonthlyForMonth.mockResolvedValue([cuotaDesde('cop-1')]);
    const loan = makeLoan({
      id: 'carro',
      cachedBalance: 40_000_000,
      annualRate: 0.18,
      monthlyInsurance: 50_000,
    });

    await payLinkedCuota('u1', { kind: 'loan', id: 'carro' }, '2026-12', loan);

    // 40.000.000 × 0,18 / 12 = 600.000 de intereses + 50.000 de seguro.
    expect(repo.payFixed).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({ id: 'cuota-carro' }),
      expect.objectContaining({ amount: 2_700_000, financeCost: 650_000 }),
    );
  });

  it('una tarjeta (o un crédito sin datos) paga sin intereses', async () => {
    repo.listFixedMonthlyForMonth.mockResolvedValue([cuotaDesde('cop-1')]);

    await payLinkedCuota('u1', { kind: 'card', id: 'carro' }, '2026-12');
    await payLinkedCuota('u1', { kind: 'loan', id: 'carro' }, '2026-12');

    for (const call of repo.payFixed.mock.calls) {
      expect(call[2]).toMatchObject({ financeCost: null });
    }
  });
});

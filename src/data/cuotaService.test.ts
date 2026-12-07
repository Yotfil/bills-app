import { beforeEach, describe, expect, it, vi } from 'vitest';
import { payLinkedCuota } from './cuotaService';
import { accountRef, makeAccount, makeFixed } from '../domain/__tests__/fixtures';

// "Pagar cuota" en 1 toque desde Tarjetas y Créditos (§5.5, §5.6). Causa B del plan de la Etapa 2:
// la cuota usa el medio guardado en el fijo, que podía ser una cuenta en dólares; el abono (en pesos)
// no bajaba el saldo visible de esa cuenta.
const repo = vi.hoisted(() => ({
  generateFixedMonthly: vi.fn(),
  listFixedMonthlyForMonth: vi.fn(),
  payFixed: vi.fn(),
  getById: vi.fn(),
}));
vi.mock('./fixedMonthlyRepository', () => ({
  generateFixedMonthly: repo.generateFixedMonthly,
  listFixedMonthlyForMonth: repo.listFixedMonthlyForMonth,
  payFixed: repo.payFixed,
  syncMonthlyAmount: vi.fn(),
}));
vi.mock('./crud', () => ({ getById: repo.getById, listAll: vi.fn() }));
vi.mock('./collections', () => ({
  accountsCol: vi.fn(() => 'accounts'),
  fixedTemplatesCol: vi.fn(),
}));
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
    repo.getById.mockResolvedValue(makeAccount({ id: 'cop-1', name: 'Bancolombia' }));

    await payLinkedCuota('u1', { kind: 'loan', id: 'carro' }, '2026-12');

    expect(repo.payFixed).toHaveBeenCalledTimes(1);
  });

  it('no paga desde una cuenta en dólares y explica qué hacer', async () => {
    repo.listFixedMonthlyForMonth.mockResolvedValue([cuotaDesde('usd-1')]);
    repo.getById.mockResolvedValue(
      makeAccount({ id: 'usd-1', name: 'Global66', foreignCurrency: 'USD', foreignAmount: 100 }),
    );

    await expect(payLinkedCuota('u1', { kind: 'loan', id: 'carro' }, '2026-12')).rejects.toThrow(
      /Global66 es una cuenta en USD/,
    );
    expect(repo.payFixed).not.toHaveBeenCalled();
  });

  it('una cuota ya pagada no se vuelve a pagar ni lee la cuenta', async () => {
    repo.listFixedMonthlyForMonth.mockResolvedValue([
      { ...cuotaDesde('usd-1'), status: 'paid' as const },
    ]);

    await payLinkedCuota('u1', { kind: 'loan', id: 'carro' }, '2026-12');

    expect(repo.getById).not.toHaveBeenCalled();
    expect(repo.payFixed).not.toHaveBeenCalled();
  });

  // Generar el mes necesita conexión (Etapa 2, PR 3): con la cuota ya generada, pagarla no la pide.
  it('si la cuota del mes ya existe, la paga sin generar el mes', async () => {
    repo.listFixedMonthlyForMonth.mockResolvedValue([cuotaDesde('cop-1')]);
    repo.getById.mockResolvedValue(makeAccount({ id: 'cop-1', name: 'Bancolombia' }));

    await payLinkedCuota('u1', { kind: 'loan', id: 'carro' }, '2026-12');

    expect(repo.generateFixedMonthly).not.toHaveBeenCalled();
    expect(repo.payFixed).toHaveBeenCalledTimes(1);
  });

  it('si la cuota del mes aún no existe, genera el mes y la paga', async () => {
    repo.listFixedMonthlyForMonth
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([cuotaDesde('cop-1')]);
    repo.getById.mockResolvedValue(makeAccount({ id: 'cop-1', name: 'Bancolombia' }));

    await payLinkedCuota('u1', { kind: 'loan', id: 'carro' }, '2026-12');

    expect(repo.generateFixedMonthly).toHaveBeenCalledWith('u1', '2026-12');
    expect(repo.payFixed).toHaveBeenCalledTimes(1);
  });
});

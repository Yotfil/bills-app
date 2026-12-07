import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reconcileAccount } from './reconciliationService';
import { makeAccount } from '../domain/__tests__/fixtures';

// Reconciliar una cuenta (§5.7). Etapa 2, PR 3: una cuenta en divisa se reconcilia EN SU MONEDA
// (`reconcileAccountForeign`); el ajuste en pesos quedaría en pesos sobre la cuenta en dólares y su
// saldo visible no cambiaría (causa F, que el PR 2 cerró en la pantalla; esto la cierra en los datos).
const data = vi.hoisted(() => ({ createTransaction: vi.fn(), listAll: vi.fn() }));
vi.mock('./transactionService', () => ({ createTransaction: data.createTransaction }));
vi.mock('./crud', () => ({ listAll: data.listAll }));
vi.mock('./collections', () => ({ categoriesCol: vi.fn() }));
vi.mock('./categoryRepository', () => ({ ADJUSTMENT_CATEGORY_NAME: 'Ajuste / Reconciliación' }));

beforeEach(() => {
  vi.clearAllMocks();
  data.listAll.mockResolvedValue([
    { id: 'cat-ajuste', name: 'Ajuste / Reconciliación', isSystem: true },
  ]);
  data.createTransaction.mockResolvedValue('txn-1');
});

describe('reconcileAccount', () => {
  it('crea el ajuste en pesos de una cuenta en pesos', async () => {
    const account = makeAccount({ id: 'cop-1', cachedBalance: 100_000 });
    await expect(reconcileAccount('u1', account, 120_000)).resolves.toBe(true);
    expect(data.createTransaction).toHaveBeenCalledTimes(1);
  });

  it('rechaza una cuenta en divisa sin escribir nada', async () => {
    const account = makeAccount({
      id: 'usd-1',
      name: 'Global66',
      cachedBalance: 400_000,
      foreignCurrency: 'USD',
      foreignAmount: 100,
    });
    await expect(reconcileAccount('u1', account, 480_000)).rejects.toThrow(/en USD/);
    expect(data.createTransaction).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { autoPayDueFixeds } from './autoPayService';
import { accountRef, makeAccount, makeFixed, makeLoan } from '../domain/__tests__/fixtures';
import type { AutoPayContext } from '../domain/autoPay';

// Auto-registro de fijos en su día de cobro (CLAUDE.md §5.3). Causa D del plan de la Etapa 2: un fijo
// que falla (p.ej. monto 0, que la validación rechaza) detenía el ciclo y los siguientes nunca se
// pagaban, en cada apertura de la app.
const repo = vi.hoisted(() => ({ autoPayFixed: vi.fn() }));
vi.mock('./fixedMonthlyRepository', () => ({ autoPayFixed: repo.autoPayFixed }));

const due = (id: string, extra: Parameters<typeof makeFixed>[0] = {}) =>
  makeFixed({ id, name: id, autoPayDay: 1, status: 'pending', ...extra });

beforeEach(() => {
  vi.clearAllMocks();
});

// Medios y deudas que existen: la cuenta en pesos de los fijos de prueba y el crédito del carro.
const ctx = (extra: Partial<AutoPayContext> = {}): AutoPayContext => ({
  accounts: [makeAccount({ id: 'acc-1' })],
  cards: [],
  loans: [makeLoan({ id: 'carro' })],
  ...extra,
});

describe('autoPayDueFixeds', () => {
  it('si un fijo falla al escribir, sigue con los demás y lo devuelve para reintentarlo', async () => {
    repo.autoPayFixed
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true);
    const fijos = [due('internet'), due('netflix'), due('luz')];

    const result = await autoPayDueFixeds('u1', fijos, 5, ctx());

    expect(repo.autoPayFixed).toHaveBeenCalledTimes(3);
    expect(result).toEqual({ paid: 2, failedIds: ['internet'], skipped: [] });
  });

  // Etapa 2, PR 3 (causa 3): el pago va en una transacción que relee el fijo del servidor.
  it('paga cada fijo con el auto-pago transaccional', async () => {
    repo.autoPayFixed.mockResolvedValue(true);

    const result = await autoPayDueFixeds('u1', [due('luz')], 5, ctx());

    expect(result).toEqual({ paid: 1, failedIds: [], skipped: [] });
    expect(repo.autoPayFixed).toHaveBeenCalledWith('u1', 'luz', null);
  });

  it('si otro dispositivo ya lo pagó, no lo cuenta como pagado aquí', async () => {
    repo.autoPayFixed.mockResolvedValue(false);

    const result = await autoPayDueFixeds('u1', [due('luz')], 5, ctx());

    expect(result).toEqual({ paid: 0, failedIds: [], skipped: [] });
  });

  it('un abono a un crédito pasa el crédito como destino', async () => {
    repo.autoPayFixed.mockResolvedValue(true);
    const abono = due('cuota', { payKind: 'debt_payment', debtTargetId: 'carro' });

    await autoPayDueFixeds('u1', [abono], 5, ctx());

    expect(repo.autoPayFixed).toHaveBeenCalledWith('u1', 'cuota', { kind: 'loan', id: 'carro' });
  });

  // D9: lo que no se puede pagar solo se salta con su motivo (para avisar) y no detiene a los demás.
  it('salta y devuelve con su motivo lo que no se puede pagar solo, y paga el resto', async () => {
    repo.autoPayFixed.mockResolvedValue(true);
    const fijos = [
      due('chatgpt', { name: 'ChatGPT', budgetedAmount: 0 }),
      due('hosting', {
        name: 'Hosting',
        paymentMethod: accountRef('usd-1'),
      }),
      due('cuota-vieja', {
        name: 'Cuota vieja',
        payKind: 'debt_payment',
        debtTargetId: 'no-existe',
      }),
      due('luz'),
    ];
    const context = ctx({
      accounts: [
        makeAccount({ id: 'acc-1' }),
        makeAccount({ id: 'usd-1', foreignCurrency: 'USD', foreignAmount: 10 }),
      ],
    });

    const result = await autoPayDueFixeds('u1', fijos, 5, context);

    expect(repo.autoPayFixed).toHaveBeenCalledTimes(1);
    expect(result.paid).toBe(1);
    expect(result.skipped).toEqual([
      { fixedId: 'chatgpt', name: 'ChatGPT', reason: 'zero_amount' },
      { fixedId: 'hosting', name: 'Hosting', reason: 'payment_method_foreign' },
      { fixedId: 'cuota-vieja', name: 'Cuota vieja', reason: 'debt_target_unavailable' },
    ]);
  });

  it('no toca los fijos que aún no llegan a su día', async () => {
    const result = await autoPayDueFixeds('u1', [due('arriendo', { autoPayDay: 20 })], 5, ctx());
    expect(repo.autoPayFixed).not.toHaveBeenCalled();
    expect(result).toEqual({ paid: 0, failedIds: [], skipped: [] });
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { autoPayDueFixeds } from './autoPayService';
import { makeFixed, makeLoan } from '../domain/__tests__/fixtures';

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

describe('autoPayDueFixeds', () => {
  it('si un fijo falla, sigue con los demás y cuenta cuántos fallaron', async () => {
    repo.autoPayFixed
      .mockRejectedValueOnce(new Error('amount_must_be_positive')) // ChatGPT en 0
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true);
    const fijos = [due('chatgpt', { budgetedAmount: 0 }), due('netflix'), due('luz')];

    const result = await autoPayDueFixeds('u1', fijos, 5, [], []);

    expect(repo.autoPayFixed).toHaveBeenCalledTimes(3);
    expect(result).toEqual({ paid: 2, failed: 1 });
  });

  // Etapa 2, PR 3 (causa 3): el pago va en una transacción que relee el fijo del servidor.
  it('paga cada fijo con el auto-pago transaccional', async () => {
    repo.autoPayFixed.mockResolvedValue(true);

    const result = await autoPayDueFixeds('u1', [due('luz')], 5, [], []);

    expect(result).toEqual({ paid: 1, failed: 0 });
    expect(repo.autoPayFixed).toHaveBeenCalledWith('u1', 'luz', null);
  });

  it('si otro dispositivo ya lo pagó, no lo cuenta como pagado aquí', async () => {
    repo.autoPayFixed.mockResolvedValue(false);

    const result = await autoPayDueFixeds('u1', [due('luz')], 5, [], []);

    expect(result).toEqual({ paid: 0, failed: 0 });
  });

  it('un abono sin deuda destino válida se salta sin contarse como fallo', async () => {
    const abono = due('cuota', { payKind: 'debt_payment', debtTargetId: 'no-existe' });
    const result = await autoPayDueFixeds('u1', [abono], 5, [], [makeLoan({ id: 'otro' })]);
    expect(repo.autoPayFixed).not.toHaveBeenCalled();
    expect(result).toEqual({ paid: 0, failed: 0 });
  });

  it('un abono a un crédito pasa el crédito como destino', async () => {
    repo.autoPayFixed.mockResolvedValue(true);
    const abono = due('cuota', { payKind: 'debt_payment', debtTargetId: 'carro' });

    await autoPayDueFixeds('u1', [abono], 5, [], [makeLoan({ id: 'carro' })]);

    expect(repo.autoPayFixed).toHaveBeenCalledWith('u1', 'cuota', { kind: 'loan', id: 'carro' });
  });

  it('no toca los fijos que aún no llegan a su día', async () => {
    const result = await autoPayDueFixeds('u1', [due('arriendo', { autoPayDay: 20 })], 5, [], []);
    expect(repo.autoPayFixed).not.toHaveBeenCalled();
    expect(result).toEqual({ paid: 0, failed: 0 });
  });
});

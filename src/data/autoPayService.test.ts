import { beforeEach, describe, expect, it, vi } from 'vitest';
import { autoPayDueFixeds } from './autoPayService';
import { makeFixed, makeLoan } from '../domain/__tests__/fixtures';

// Auto-registro de fijos en su día de cobro (CLAUDE.md §5.3). Causa D del plan de la Etapa 2: un fijo
// que falla (p.ej. monto 0, que la validación rechaza) detenía el ciclo y los siguientes nunca se
// pagaban, en cada apertura de la app.
const repo = vi.hoisted(() => ({ payFixed: vi.fn() }));
vi.mock('./fixedMonthlyRepository', () => ({ payFixed: repo.payFixed }));

const due = (id: string, extra: Parameters<typeof makeFixed>[0] = {}) =>
  makeFixed({ id, name: id, autoPayDay: 1, status: 'pending', ...extra });

beforeEach(() => {
  vi.clearAllMocks();
});

describe('autoPayDueFixeds', () => {
  it('si un fijo falla, sigue con los demás y cuenta cuántos fallaron', async () => {
    repo.payFixed
      .mockRejectedValueOnce(new Error('amount_must_be_positive')) // ChatGPT en 0
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);
    const fijos = [due('chatgpt', { budgetedAmount: 0 }), due('netflix'), due('luz')];

    const result = await autoPayDueFixeds('u1', fijos, 5, [], []);

    expect(repo.payFixed).toHaveBeenCalledTimes(3);
    expect(result).toEqual({ paid: 2, failed: 1 });
  });

  it('paga con el monto del fijo del mes y lo marca como auto-pagado', async () => {
    repo.payFixed.mockResolvedValue(undefined);
    const luz = due('luz', { budgetedAmount: 215_000 });

    const result = await autoPayDueFixeds('u1', [luz], 5, [], []);

    expect(result).toEqual({ paid: 1, failed: 0 });
    expect(repo.payFixed).toHaveBeenCalledWith(
      'u1',
      luz,
      { amount: 215_000, paymentMethod: luz.paymentMethod, debtTarget: null },
      { auto: true },
    );
  });

  it('un abono sin deuda destino válida se salta sin contarse como fallo', async () => {
    const abono = due('cuota', { payKind: 'debt_payment', debtTargetId: 'no-existe' });
    const result = await autoPayDueFixeds('u1', [abono], 5, [], [makeLoan({ id: 'otro' })]);
    expect(repo.payFixed).not.toHaveBeenCalled();
    expect(result).toEqual({ paid: 0, failed: 0 });
  });

  it('no toca los fijos que aún no llegan a su día', async () => {
    const result = await autoPayDueFixeds('u1', [due('arriendo', { autoPayDay: 20 })], 5, [], []);
    expect(repo.payFixed).not.toHaveBeenCalled();
    expect(result).toEqual({ paid: 0, failed: 0 });
  });
});

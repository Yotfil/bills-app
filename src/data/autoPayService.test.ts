import { beforeEach, describe, expect, it, vi } from 'vitest';
import { autoPayDueFixeds } from './autoPayService';
import { makeAccount, makeFixed, makeLoan } from '../domain/__tests__/fixtures';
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
      .mockResolvedValueOnce('paid')
      .mockResolvedValueOnce('paid');
    const fijos = [due('internet'), due('netflix'), due('luz')];

    const result = await autoPayDueFixeds('u1', fijos, 5, ctx());

    expect(repo.autoPayFixed).toHaveBeenCalledTimes(3);
    expect(result).toEqual({ paid: 2, failedIds: ['internet'], skipped: [] });
  });

  // Etapa 2, PR 3: la transacción decide con la copia del servidor, con el día y los medios.
  it('pasa a la transacción el día de hoy, los días del mes y los medios', async () => {
    repo.autoPayFixed.mockResolvedValue('paid');
    const context = ctx();

    const result = await autoPayDueFixeds('u1', [due('luz')], 5, context, 30);

    expect(result).toEqual({ paid: 1, failedIds: [], skipped: [] });
    expect(repo.autoPayFixed).toHaveBeenCalledWith('u1', 'luz', {
      todayDay: 5,
      daysInMonth: 30,
      context,
    });
  });

  it('si en el servidor ya no tocaba (otro dispositivo lo pagó o lo cambió), no cuenta nada', async () => {
    repo.autoPayFixed.mockResolvedValue('not_due');

    const result = await autoPayDueFixeds('u1', [due('luz')], 5, ctx());

    expect(result).toEqual({ paid: 0, failedIds: [], skipped: [] });
  });

  // D9: lo que no se puede pagar solo se devuelve con su motivo (para avisar) y no detiene a los demás.
  it('devuelve con su nombre y motivo lo que se saltó, y sigue con el resto', async () => {
    repo.autoPayFixed.mockResolvedValueOnce('payment_method_foreign').mockResolvedValueOnce('paid');
    const fijos = [due('hosting', { name: 'Hosting' }), due('luz')];

    const result = await autoPayDueFixeds('u1', fijos, 5, ctx());

    expect(result).toEqual({
      paid: 1,
      failedIds: [],
      skipped: [{ fixedId: 'hosting', name: 'Hosting', reason: 'payment_method_foreign' }],
    });
  });

  it('no toca los fijos que aún no llegan a su día', async () => {
    const result = await autoPayDueFixeds('u1', [due('arriendo', { autoPayDay: 20 })], 5, ctx());
    expect(repo.autoPayFixed).not.toHaveBeenCalled();
    expect(result).toEqual({ paid: 0, failedIds: [], skipped: [] });
  });
});

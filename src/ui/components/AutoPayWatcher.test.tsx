import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { AutoPayWatcher } from './AutoPayWatcher';
import { useSessionStore } from '../../store/sessionStore';
import { useToastStore } from '../../store/toastStore';
import { makeAccount, makeFixed } from '../../domain/__tests__/fixtures';
import type { Account } from '../../domain/types';

// Auto-pago de fijos al abrir la app (§5.3). D9 (Etapa 2, PR 3): lo que no se puede pagar solo se avisa
// para pagarlo a mano; lo que falla al escribir (p.ej. sin señal) se reintenta al volver la conexión.
const service = vi.hoisted(() => ({ autoPayDueFixeds: vi.fn() }));
vi.mock('../../data/autoPayService', () => ({ autoPayDueFixeds: service.autoPayDueFixeds }));
vi.mock('../../data/usageTracker', () => ({ track: vi.fn() }));
vi.mock('../hooks/useFixedMonthly', () => ({
  useFixedMonthly: () => ({
    items: [makeFixed({ id: 'luz', name: 'Luz', autoPayDay: 1, status: 'pending' })],
    loading: false,
  }),
}));
const empty = vi.hoisted(() => (_uid: string, cb: (items: unknown[]) => void) => {
  cb([]);
  return () => {};
});
vi.mock('../../data/accountRepository', () => ({
  subscribeAccounts: (_uid: string, cb: (items: Account[]) => void) => {
    cb([makeAccount({ id: 'acc-1' })]);
    return () => {};
  },
}));
vi.mock('../../data/cardRepository', () => ({ subscribeCards: empty }));
vi.mock('../../data/loanRepository', () => ({ subscribeLoans: empty }));

beforeEach(() => {
  vi.clearAllMocks();
  useToastStore.setState({ toast: null, error: null });
  useSessionStore.setState({
    user: { uid: 'u1', email: 'a@b.co', displayName: null },
  } as Partial<ReturnType<typeof useSessionStore.getState>>);
});

describe('AutoPayWatcher', () => {
  it('pasa las cuentas al auto-pago (para saltar medios archivados o en dólares)', async () => {
    service.autoPayDueFixeds.mockResolvedValue({ paid: 1, failedIds: [], skipped: [] });
    render(<AutoPayWatcher />);
    await vi.waitFor(() => expect(service.autoPayDueFixeds).toHaveBeenCalledTimes(1));
    const context = service.autoPayDueFixeds.mock.calls[0]![3];
    expect(context.accounts.map((a: Account) => a.id)).toEqual(['acc-1']);
  });

  it('avisa los fijos que no se pudieron pagar solos', async () => {
    service.autoPayDueFixeds.mockResolvedValue({
      paid: 0,
      failedIds: [],
      skipped: [{ fixedId: 'luz', name: 'Luz', reason: 'zero_amount' }],
    });
    render(<AutoPayWatcher />);
    await vi.waitFor(() => expect(useToastStore.getState().toast?.text).toMatch(/Luz/));
  });

  it('reintenta al volver la señal lo que falló al escribir', async () => {
    service.autoPayDueFixeds
      .mockResolvedValueOnce({ paid: 0, failedIds: ['luz'], skipped: [] })
      .mockResolvedValue({ paid: 1, failedIds: [], skipped: [] });
    render(<AutoPayWatcher />);
    await vi.waitFor(() => expect(service.autoPayDueFixeds).toHaveBeenCalledTimes(1));

    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });

    await vi.waitFor(() => expect(service.autoPayDueFixeds).toHaveBeenCalledTimes(2));
  });

  it('no reintenta lo que falló hasta que vuelve la señal (aunque cambien los datos)', async () => {
    service.autoPayDueFixeds.mockResolvedValue({ paid: 0, failedIds: ['luz'], skipped: [] });
    const { rerender } = render(<AutoPayWatcher />);
    await vi.waitFor(() => expect(service.autoPayDueFixeds).toHaveBeenCalledTimes(1));

    rerender(<AutoPayWatcher />);
    await new Promise((r) => setTimeout(r, 20));

    expect(service.autoPayDueFixeds).toHaveBeenCalledTimes(1);
  });

  it('si la señal volvió mientras corría el intento que falló, reintenta enseguida', async () => {
    let finishFirst!: (value: unknown) => void;
    service.autoPayDueFixeds
      .mockReturnValueOnce(new Promise((resolve) => (finishFirst = resolve)))
      .mockResolvedValue({ paid: 1, failedIds: [], skipped: [] });
    render(<AutoPayWatcher />);
    await vi.waitFor(() => expect(service.autoPayDueFixeds).toHaveBeenCalledTimes(1));

    await act(async () => {
      window.dispatchEvent(new Event('online')); // vuelve la señal con el intento aún corriendo
    });
    await act(async () => {
      finishFirst({ paid: 0, failedIds: ['luz'], skipped: [] });
    });

    await vi.waitFor(() => expect(service.autoPayDueFixeds).toHaveBeenCalledTimes(2));
  });

  it('el aviso de los saltados no pisa un aviso que ya está en pantalla (p.ej. con Deshacer)', async () => {
    useToastStore.getState().show('Gasto anotado', { undo: () => {} });
    service.autoPayDueFixeds.mockResolvedValue({
      paid: 0,
      failedIds: [],
      skipped: [{ fixedId: 'luz', name: 'Luz', reason: 'zero_amount' }],
    });
    render(<AutoPayWatcher />);
    await vi.waitFor(() => expect(service.autoPayDueFixeds).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 20));

    expect(useToastStore.getState().toast?.text).toBe('Gasto anotado');
  });
});

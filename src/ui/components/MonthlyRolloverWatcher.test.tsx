import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { MonthlyRolloverWatcher } from './MonthlyRolloverWatcher';
import { useSessionStore } from '../../store/sessionStore';
import { makeTemplate } from '../../domain/__tests__/fixtures';
import type { FixedObligationTemplate } from '../../domain/types';

// Rollover automático del mes (§5.10). Generar el mes necesita conexión (Etapa 2, PR 3): si falla sin
// señal, se reintenta cuando vuelve la red, en vez de quedarse sin generar hasta reabrir la app.
const repo = vi.hoisted(() => ({ generateFixedMonthly: vi.fn() }));
vi.mock('../../data/fixedMonthlyRepository', () => ({
  generateFixedMonthly: repo.generateFixedMonthly,
}));
vi.mock('../hooks/useFixedMonthly', () => ({
  useFixedMonthly: () => ({ items: [], loading: false }),
}));
vi.mock('../../data/fixedTemplateRepository', () => ({
  subscribeFixedTemplates: (_uid: string, cb: (items: FixedObligationTemplate[]) => void) => {
    cb([makeTemplate({ id: 'tpl-luz' })]);
    return () => {};
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  useSessionStore.setState({
    user: { uid: 'u1', email: 'a@b.co', displayName: null },
  } as Partial<ReturnType<typeof useSessionStore.getState>>);
});

describe('MonthlyRolloverWatcher', () => {
  it('genera el mes una vez al abrir la app', async () => {
    repo.generateFixedMonthly.mockResolvedValue(1);
    render(<MonthlyRolloverWatcher />);
    await vi.waitFor(() => expect(repo.generateFixedMonthly).toHaveBeenCalledTimes(1));
  });

  it('si falla sin conexión, reintenta cuando vuelve la señal', async () => {
    repo.generateFixedMonthly.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(1);
    render(<MonthlyRolloverWatcher />);
    await vi.waitFor(() => expect(repo.generateFixedMonthly).toHaveBeenCalledTimes(1));

    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });

    await vi.waitFor(() => expect(repo.generateFixedMonthly).toHaveBeenCalledTimes(2));
  });

  it('si la señal volvió mientras generaba y luego falló, reintenta enseguida', async () => {
    let failFirst!: (error: Error) => void;
    repo.generateFixedMonthly
      .mockReturnValueOnce(new Promise((_resolve, reject) => (failFirst = reject)))
      .mockResolvedValue(1);
    render(<MonthlyRolloverWatcher />);
    await vi.waitFor(() => expect(repo.generateFixedMonthly).toHaveBeenCalledTimes(1));

    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    await act(async () => {
      failFirst(new Error('offline'));
    });

    await vi.waitFor(() => expect(repo.generateFixedMonthly).toHaveBeenCalledTimes(2));
  });
});

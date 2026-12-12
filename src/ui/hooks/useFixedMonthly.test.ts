import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useFixedMonthly } from './useFixedMonthly';
import { makeFixed } from '../../domain/__tests__/fixtures';
import { useSessionStore } from '../../store/sessionStore';
import type { FixedObligationMonthly } from '../../domain/types';

// Fijos de un mes en vivo. Lo delicado es el cambio de mes: hasta que llega el mes nuevo, lo que hay son
// los fijos del anterior, y nadie debe tomarlos por los de este.
type Listener = (items: FixedObligationMonthly[]) => void;
const listeners = vi.hoisted(() => new Map<string, Listener>());
vi.mock('../../data/fixedMonthlyRepository', () => ({
  subscribeFixedMonthly: (_uid: string, month: string, onChange: Listener) => {
    listeners.set(month, onChange);
    return () => listeners.delete(month);
  },
}));

const deliver = (month: string, items: FixedObligationMonthly[]) =>
  act(() => listeners.get(month)?.(items));

beforeEach(() => {
  listeners.clear();
  useSessionStore.setState({ user: { uid: 'uid-1', email: 'a@test.com' } as never });
});

describe('useFixedMonthly', () => {
  it('carga hasta que llegan los fijos del mes', () => {
    const { result } = renderHook(() => useFixedMonthly('2026-12'));
    expect(result.current.loading).toBe(true);

    deliver('2026-12', [makeFixed({ id: 'dic-luz', month: '2026-12' })]);
    expect(result.current.loading).toBe(false);
    expect(result.current.items.map((f) => f.id)).toEqual(['dic-luz']);
  });

  it('al cambiar de mes vuelve a cargar desde el primer render, sin dar por listos los del anterior', () => {
    const seen: boolean[] = [];
    const { result, rerender } = renderHook(
      ({ month }) => {
        const state = useFixedMonthly(month);
        seen.push(state.loading);
        return state;
      },
      { initialProps: { month: '2026-12' } },
    );
    deliver('2026-12', [makeFixed({ id: 'dic-luz', month: '2026-12' })]);

    seen.length = 0;
    rerender({ month: '2027-01' });
    // Ningún render de enero dijo "listo" con los fijos de diciembre.
    expect(seen.every((loading) => loading)).toBe(true);

    deliver('2027-01', []);
    expect(result.current.loading).toBe(false);
    expect(result.current.items).toEqual([]);
  });

  it('al volver de un mes vacío también carga: la lista vacía no es la del mes al que se vuelve', () => {
    const seen: boolean[] = [];
    const { rerender } = renderHook(
      ({ month }) => {
        const state = useFixedMonthly(month);
        seen.push(state.loading);
        return state;
      },
      { initialProps: { month: '2027-01' } },
    );
    deliver('2027-01', []); // enero sin generar

    seen.length = 0;
    rerender({ month: '2026-12' });
    expect(seen.every((loading) => loading)).toBe(true);
  });
});

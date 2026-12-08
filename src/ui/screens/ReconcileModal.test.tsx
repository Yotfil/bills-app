import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ReconcileModal } from './ReconcileModal';
import type { ReconcileTarget } from './ReconcileTarget';

// Causa F del plan de la Etapa 2: sin la tasa del día, reconciliar una cuenta en dólares caía a pesos
// (el ajuste quedaba en pesos sobre la cuenta y se perdía al volver la tasa). Y si la tasa llegaba con
// el modal abierto, lo escrito en pesos pasaba a leerse como dólares.
vi.mock('../../data/usageTracker', () => ({ track: vi.fn() }));

function usdTarget(copPerUnit: number | null): ReconcileTarget {
  return {
    id: 'acc-usd',
    name: 'Global66',
    registeredValue: 400_000,
    registeredLabel: 'Saldo registrado',
    inputLabel: 'Saldo real de la cuenta (USD)',
    goodDirection: 'increase',
    reconcile: vi.fn(async () => true),
    foreignCurrency: 'USD',
    foreignAmount: 100,
    copPerUnit,
    reconcileForeign: vi.fn(async () => true),
  };
}

const typeRealValue = (value: string) =>
  fireEvent.change(screen.getByLabelText('Saldo real de la cuenta (USD)'), { target: { value } });

describe('ReconcileModal — cuenta en divisa', () => {
  it('sin la tasa del día avisa y no deja reconciliar (ni en pesos ni en dólares)', () => {
    const target = usdTarget(null);
    render(<ReconcileModal open target={target} onClose={vi.fn()} />);

    expect(screen.getByText(/Sin la tasa del día para USD/)).toBeInTheDocument();
    typeRealValue('120');
    const confirm = screen.getByRole('button', { name: 'Reconciliar' });
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(target.reconcile).not.toHaveBeenCalled();
    expect(target.reconcileForeign).not.toHaveBeenCalled();
  });

  it('si la tasa llega con el modal abierto, lo escrito sigue siendo en dólares', async () => {
    const onClose = vi.fn();
    const { rerender } = render(<ReconcileModal open target={usdTarget(null)} onClose={onClose} />);
    // Con decimales: el campo en pesos los descartaría (quedaría 125) y el de dólares los conserva.
    typeRealValue('12,5');

    const withRate = usdTarget(4000);
    rerender(<ReconcileModal open target={withRate} onClose={onClose} />);
    expect(screen.queryByText(/Sin la tasa del día/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reconciliar' }));

    await vi.waitFor(() => expect(withRate.reconcileForeign).toHaveBeenCalledWith(12.5, ''));
    expect(withRate.reconcile).not.toHaveBeenCalled();
  });
});

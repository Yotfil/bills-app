import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FixedRow } from './FixedRow';
import { makeFixed } from '../../../domain/__tests__/fixtures';
import type { FixedObligationMonthly } from '../../../domain/types';

// Fila de un fijo del mes (§8.3). Etapa 2, PR 5: "Ya lo anoté" (D2) y "Este mes no aplica" (D12).
function renderRow(fixed: FixedObligationMonthly) {
  const handlers = {
    onPay: vi.fn(),
    onLink: vi.fn(),
    onNotApplicable: vi.fn(),
    onApplicable: vi.fn(),
    onRevert: vi.fn(),
  };
  render(
    <ul>
      <FixedRow fixed={fixed} {...handlers} />
    </ul>,
  );
  return handlers;
}

describe('FixedRow', () => {
  it('un fijo pendiente ofrece pagar, "Ya lo anoté" y "Este mes no aplica"', () => {
    const handlers = renderRow(makeFixed({ status: 'pending' }));
    expect(screen.getByRole('button', { name: 'Pagar' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ya lo anoté' }));
    fireEvent.click(screen.getByRole('button', { name: 'Este mes no aplica' }));

    expect(handlers.onLink).toHaveBeenCalledTimes(1);
    expect(handlers.onNotApplicable).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/sin movimiento/)).not.toBeInTheDocument();
  });

  it('sin "Destinado": un fijo pendiente no ofrece destinarlo (Etapa 3, PR 2)', () => {
    renderRow(makeFixed({ status: 'pending' }));
    expect(screen.getByText('Pendiente')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Destinar' })).not.toBeInTheDocument();
    expect(screen.queryByText(/estinad/)).not.toBeInTheDocument();
  });

  it('un fijo que no aplica este mes lo muestra y solo ofrece deshacerlo', () => {
    const handlers = renderRow(makeFixed({ status: 'pending', notApplicable: true }));
    expect(screen.getByText('No aplica')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pagar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ya lo anoté' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Este mes sí aplica' }));
    expect(handlers.onApplicable).toHaveBeenCalledTimes(1);
  });

  it('un fijo pagado solo ofrece deshacer el pago', () => {
    renderRow(makeFixed({ status: 'paid', transactionId: 'txn-1' }));
    expect(screen.getByRole('button', { name: 'Deshacer pago' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Este mes no aplica' })).not.toBeInTheDocument();
  });
});

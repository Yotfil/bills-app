import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Timestamp } from 'firebase/firestore';
import { TransactionRow } from './TransactionRow';
import { makeTransaction } from '../testing/makeTransaction';
import { formatCop } from '../../lib/currency';

// Fila de un movimiento (§8.2), compartida por el Registro, los movimientos de una cuenta y Anotar.
function renderRow(showDay?: boolean, onSelect = vi.fn()) {
  const txn = makeTransaction({ id: 't1', concept: 'Café', amount: 9500, tags: ['hormiga'] });
  render(
    <ul>
      <TransactionRow
        txn={txn}
        category={undefined}
        methodName="Nequi"
        showDay={showDay}
        onSelect={onSelect}
      />
    </ul>,
  );
  return { txn, onSelect };
}

describe('TransactionRow', () => {
  it('muestra concepto, antojo, tipo y medio, y el gasto en negativo', () => {
    renderRow();
    expect(screen.getByText('Café 🐜')).toBeInTheDocument();
    expect(screen.getByText('Gasto · Nequi')).toBeInTheDocument();
    // El formato de pesos trae un espacio no separable; el texto del DOM se compara ya normalizado.
    expect(screen.getByText(`−${formatCop(9500).replace(/\s/g, ' ')}`)).toBeInTheDocument();
  });

  it('con showDay agrega el día antes del tipo (listas que no agrupan por día)', () => {
    renderRow(true);
    expect(screen.getByText('Hoy · Gasto · Nequi')).toBeInTheDocument();
  });

  it('al tocarla entrega el movimiento', () => {
    const { txn, onSelect } = renderRow();
    fireEvent.click(screen.getByRole('button'));
    expect(onSelect).toHaveBeenCalledWith(txn);
  });

  it('un movimiento de otro mes contable muestra ese mes', () => {
    const txn = makeTransaction({
      id: 't2',
      concept: 'Arriendo',
      periodMonth: '2027-01',
      date: Timestamp.fromDate(new Date(2026, 11, 28, 12)),
    });
    render(
      <ul>
        <TransactionRow txn={txn} category={undefined} methodName="Ahorros" onSelect={vi.fn()} />
      </ul>,
    );
    expect(screen.getByText(/enero/i)).toBeInTheDocument();
  });
});

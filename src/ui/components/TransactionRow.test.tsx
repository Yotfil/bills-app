import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Timestamp } from 'firebase/firestore';
import { TransactionRow } from './TransactionRow';
import { makeTransaction } from '../testing/makeTransaction';
import { formatCop, formatForeignAmount } from '../../lib/currency';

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

  // Etapa 2, PR 7 (D3): los dólares de un abono a la deuda en divisa salen (no entran).
  it('un abono a la deuda en dólares muestra los dólares abonados en negativo', () => {
    const txn = makeTransaction({
      id: 't3',
      concept: 'Abono TC',
      type: 'debt_payment',
      categoryId: null,
      destination: { kind: 'card', id: 'tc' },
      amount: 480_000,
      destinationForeignCurrency: 'USD',
      destinationForeignAmount: 120.5,
    });
    render(
      <ul>
        <TransactionRow txn={txn} category={undefined} methodName="Ahorros" onSelect={vi.fn()} />
      </ul>,
    );
    expect(screen.getByText(`−${formatForeignAmount(120.5)} USD`)).toBeInTheDocument();
  });

  // Etapa 2, PR 8 (D4): un ingreso que llega a una tarjeta es una devolución o un cashback.
  it('un ingreso a una tarjeta se rotula "Devolución"', () => {
    const txn = makeTransaction({
      id: 't5',
      concept: 'Cashback',
      type: 'income',
      categoryId: null,
      source: null,
      destination: { kind: 'card', id: 'tc' },
      amount: 35_000,
    });
    render(
      <ul>
        <TransactionRow txn={txn} category={undefined} methodName="Visa" onSelect={vi.fn()} />
      </ul>,
    );
    expect(screen.getByText(/Devolución · Visa/)).toBeInTheDocument();
    expect(screen.getByText(`+${formatCop(35_000).replace(/\s/g, ' ')}`)).toBeInTheDocument();
  });

  // El "−" es solo del abono: en una transferencia entre monedas los dólares del destino entran.
  it('una transferencia de pesos a dólares sigue mostrando los dólares que entran con "+"', () => {
    const txn = makeTransaction({
      id: 't4',
      concept: 'Compra de dólares',
      type: 'transfer',
      categoryId: null,
      destination: { kind: 'account', id: 'acc-usd' },
      amount: 480_000,
      destinationAmount: 480_000,
      destinationForeignCurrency: 'USD',
      destinationForeignAmount: 120.5,
    });
    render(
      <ul>
        <TransactionRow txn={txn} category={undefined} methodName="Ahorros" onSelect={vi.fn()} />
      </ul>,
    );
    expect(screen.getByText(`+${formatForeignAmount(120.5)} USD`)).toBeInTheDocument();
  });
});

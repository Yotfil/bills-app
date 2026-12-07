import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Timestamp } from 'firebase/firestore';
import { LinkFixedModal } from './LinkFixedModal';
import { accountRef, makeFixed, makeTxn, STUB_TS } from '../../../domain/__tests__/fixtures';
import type { Transaction, TransactionDraft } from '../../../domain/types';

// "Ya lo anoté" (D2, Etapa 2, PR 5): el dueño elige el movimiento con el que ya pagó el fijo.
const onDay = (iso: string) => Timestamp.fromDate(new Date(`${iso}T12:00:00`));
const txn = (id: string, partial: Partial<TransactionDraft> = {}): Transaction => ({
  id,
  createdAt: STUB_TS,
  updatedAt: STUB_TS,
  schemaVersion: 1,
  ...makeTxn({ date: onDay('2026-12-05'), source: accountRef('acc-1'), ...partial }),
});

const luz = makeFixed({
  id: 'fx-luz',
  month: '2026-12',
  name: 'Luz',
  budgetedAmount: 230_000,
  categoryId: 'cat-servicios',
});

function renderModal(transactions: Transaction[], onConfirm = vi.fn(async () => {})) {
  const onClose = vi.fn();
  render(
    <LinkFixedModal
      open
      fixed={luz}
      transactions={transactions}
      accounts={[]}
      methodLabel={() => 'Bancolombia'}
      onClose={onClose}
      onConfirm={onConfirm}
    />,
  );
  return { onConfirm, onClose };
}

describe('LinkFixedModal', () => {
  it('lista los candidatos con el más parecido primero', () => {
    renderModal([
      txn('comida', { concept: 'Almuerzo', categoryId: 'cat-comidas', amount: 30_000 }),
      txn('luz', { concept: 'Pago luz', categoryId: 'cat-servicios', amount: 215_000 }),
    ]);
    const options = screen.getAllByRole('radio').map((o) => o.closest('label')?.textContent);
    expect(options[0]).toMatch(/Pago luz/);
    expect(options[1]).toMatch(/Almuerzo/);
  });

  it('enlaza el movimiento elegido y se cierra', async () => {
    const pagoLuz = txn('luz', { concept: 'Pago luz', categoryId: 'cat-servicios' });
    const { onConfirm, onClose } = renderModal([pagoLuz]);
    const enlazar = screen.getByRole('button', { name: 'Enlazar' });
    expect(enlazar).toBeDisabled(); // sin elegir, no hay nada que enlazar

    fireEvent.click(screen.getByRole('radio'));
    fireEvent.click(enlazar);

    await vi.waitFor(() => expect(onConfirm).toHaveBeenCalledWith(pagoLuz));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('sin movimientos que enlazar, explica qué hacer', () => {
    renderModal([txn('ya-enlazado', { categoryId: 'cat-servicios', fixedMonthlyId: 'fx-agua' })]);
    expect(
      screen.getByText(/No hay gastos sin enlazar de diciembre ni de los meses vecinos/),
    ).toBeInTheDocument();
  });
});

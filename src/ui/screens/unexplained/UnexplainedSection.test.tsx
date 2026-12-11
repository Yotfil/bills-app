import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Timestamp } from 'firebase/firestore';
import { UnexplainedSection } from './UnexplainedSection';
import { useSessionStore } from '../../../store/sessionStore';
import type { Transaction } from '../../../domain/types';

// Etapa 2, PR 12 (D7): "Sin explicar este mes" en Más › Cuentas.

const feed = vi.hoisted(() => ({ transactions: [] as unknown[] }));
const subscribe = vi.hoisted(
  () => (items: () => unknown[]) => (_uid: string, cb: (list: unknown[]) => void) => {
    cb(items());
    return () => {};
  },
);
vi.mock('../../../data/transactionRepository', () => ({
  subscribeTransactions: subscribe(() => feed.transactions),
}));
vi.mock('../../../data/accountRepository', () => ({
  subscribeAccounts: subscribe(() => [{ id: 'acc-1', name: 'Nequi' }]),
}));
vi.mock('../../../data/cardRepository', () => ({ subscribeCards: subscribe(() => []) }));
vi.mock('../../../data/loanRepository', () => ({ subscribeLoans: subscribe(() => []) }));
vi.mock('../../../data/categoryRepository', () => ({ subscribeCategories: subscribe(() => []) }));
// La edición se prueba en su propio archivo: aquí basta saber qué movimiento se abre.
vi.mock('../EditTransactionModal', () => ({
  EditTransactionModal: ({ transaction }: { transaction: Transaction | null }) =>
    transaction ? <p>Editando {transaction.id}</p> : null,
}));

const now = Timestamp.fromDate(new Date());
const lastYear = Timestamp.fromDate(new Date(new Date().getFullYear() - 1, 0, 15));
const adjustment = (id: string, amount: number, partial: Partial<Transaction> = {}) =>
  ({
    id,
    type: 'adjustment',
    amount,
    concept: 'Diferencia sin explicar',
    categoryId: 'cat-ajuste',
    source: { kind: 'account', id: 'acc-1' },
    destination: null,
    adjustmentDirection: 'decrease',
    tags: [],
    note: null,
    fixedMonthlyId: null,
    periodMonth: null,
    date: now,
    cuadre: 'unknown',
    ...partial,
  }) as unknown as Transaction;

beforeEach(() => {
  useSessionStore.setState({
    user: { uid: 'u1', email: 'a@b.co', displayName: null },
    status: 'authenticated',
  });
});

describe('UnexplainedSection', () => {
  it('no aparece si no hay nada sin explicar este mes', () => {
    feed.transactions = [
      adjustment('viejo', 9_000, { cuadre: undefined }), // ajuste de antes del PR 10
      adjustment('otro-mes', 7_000, { date: lastYear }),
    ];
    const { container } = render(<UnexplainedSection />);
    expect(container).toBeEmptyDOMElement();
  });

  it('suma faltantes y sobrantes del mes y, al tocarla, lista los cuadres', () => {
    feed.transactions = [
      adjustment('t1', 50_000),
      adjustment('t2', 30_000, { adjustmentDirection: 'increase' }),
      adjustment('otro-mes', 7_000, { date: lastYear }),
    ];
    render(<UnexplainedSection />);
    expect(screen.getByText('🕳️ Sin explicar este mes')).toBeInTheDocument();
    expect(screen.getByText(/80\.000/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Sin explicar este mes/ }));
    expect(screen.getAllByText('Diferencia sin explicar')).toHaveLength(2);
    expect(screen.getAllByText(/Nequi/).length).toBeGreaterThanOrEqual(2);
  });

  it('tocar un cuadre de la lista lo abre para revisarlo', () => {
    feed.transactions = [adjustment('t1', 50_000)];
    render(<UnexplainedSection />);
    fireEvent.click(screen.getByRole('button', { name: /Sin explicar este mes/ }));
    fireEvent.click(screen.getByText('Diferencia sin explicar'));
    expect(screen.getByText('Editando t1')).toBeInTheDocument();
  });
});

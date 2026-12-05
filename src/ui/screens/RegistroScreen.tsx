import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useUserCollection } from '../hooks/useUserCollection';
import { DisponibleRealBar } from '../components/DisponibleRealBar';
import { TransactionList } from '../components/TransactionList';
import { EditTransactionModal } from './EditTransactionModal';
import { TransactionFilters } from './TransactionFilters';
import { subscribeTransactions } from '../../data/transactionRepository';
import { subscribeAccounts } from '../../data/accountRepository';
import { subscribeCards } from '../../data/cardRepository';
import { subscribeLoans } from '../../data/loanRepository';
import { subscribeCategories } from '../../data/categoryRepository';
import {
  EMPTY_TRANSACTION_FILTER,
  filterTransactions,
  isFilterActive,
} from '../../domain/transactionFilters';
import type { TransactionFilter } from '../../domain/transactionFilters';
import type { Account, Category, CreditCard, Loan, Transaction } from '../../domain/types';
import { track } from '../../data/usageTracker';

export function RegistroScreen() {
  const { items: transactions, loading } = useUserCollection<Transaction>(subscribeTransactions);
  const { items: accounts } = useUserCollection<Account>(subscribeAccounts);
  const { items: cards } = useUserCollection<CreditCard>(subscribeCards);
  const { items: loans } = useUserCollection<Loan>(subscribeLoans);
  const { items: categories } = useUserCollection<Category>(subscribeCategories);
  const [editing, setEditing] = useState<Transaction | null>(null);

  // El filtro (§8.2) arranca con la categoría que llega desde la dona del dashboard (§8.1).
  const [searchParams] = useSearchParams();
  const [filter, setFilter] = useState<TransactionFilter>(() => ({
    ...EMPTY_TRANSACTION_FILTER,
    categoryId: searchParams.get('cat'),
  }));

  const visible = useMemo(
    () => filterTransactions(transactions, filter),
    [transactions, filter],
  );

  // Registro de uso: qué filtros se usan de verdad. El texto buscado no se guarda, solo que se buscó
  // (y una sola vez por búsqueda, no por tecla).
  function handleFilterChange(next: TransactionFilter) {
    const fields = (Object.keys(next) as Array<keyof TransactionFilter>).filter(
      (key) => next[key] !== filter[key] && (key !== 'text' || filter.text === ''),
    );
    if (fields.length > 0) track('registro_filter', { fields: fields.join(',') });
    setFilter(next);
  }

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4 p-4 pb-24">
      <DisponibleRealBar />
      <h1 className="text-xl font-bold text-slate-800">Registro</h1>

      {transactions.length > 0 && (
        <TransactionFilters
          filter={filter}
          onChange={handleFilterChange}
          categories={categories}
          accounts={accounts}
          cards={cards}
          loans={loans}
        />
      )}

      {loading && <p className="text-slate-400">Cargando…</p>}
      {!loading && transactions.length === 0 && (
        <p className="text-slate-500">
          Aún no hay movimientos.{' '}
          <Link to="/" className="font-medium text-slate-700 underline">
            Anota el primero
          </Link>
          .
        </p>
      )}
      {!loading && transactions.length > 0 && visible.length === 0 && (
        <p className="text-slate-500">
          Ningún movimiento coincide con el filtro.{' '}
          {isFilterActive(filter) && (
            <button
              type="button"
              onClick={() => setFilter(EMPTY_TRANSACTION_FILTER)}
              className="font-medium text-slate-700 underline"
            >
              Limpiar
            </button>
          )}
        </p>
      )}

      <TransactionList
        transactions={visible}
        categories={categories}
        accounts={accounts}
        cards={cards}
        loans={loans}
        onSelect={setEditing}
      />

      <EditTransactionModal transaction={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

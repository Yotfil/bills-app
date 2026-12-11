import { useMemo } from 'react';
import { Modal } from '../../components/Modal';
import { TransactionRow } from '../../components/TransactionRow';
import { useUserCollection } from '../../hooks/useUserCollection';
import { subscribeAccounts } from '../../../data/accountRepository';
import { subscribeCards } from '../../../data/cardRepository';
import { subscribeLoans } from '../../../data/loanRepository';
import { subscribeCategories } from '../../../data/categoryRepository';
import { buildEntityNameLookup } from '../../../lib/entityRef';
import { formatCop } from '../../../lib/currency';
import type { Account, Category, CreditCard, Loan } from '../../../domain/types';
import type { UnexplainedListModalProps } from './UnexplainedListModalProps';

// Los cuadres "No sé" del mes (D7): qué cuenta, cuándo y cuánto. Tocar uno lo abre para revisarlo o
// borrarlo; si después se descubre qué fue, se borra y se cuadra otra vez con el motivo.
export function UnexplainedListModal({
  open,
  entries,
  total,
  onSelect,
  onClose,
}: UnexplainedListModalProps) {
  const { items: accounts } = useUserCollection<Account>(subscribeAccounts);
  const { items: cards } = useUserCollection<CreditCard>(subscribeCards);
  const { items: loans } = useUserCollection<Loan>(subscribeLoans);
  const { items: categories } = useUserCollection<Category>(subscribeCategories);
  const entityName = useMemo(
    () => buildEntityNameLookup({ accounts, cards, loans }),
    [accounts, cards, loans],
  );

  return (
    <Modal open={open} title="Sin explicar este mes" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-slate-500">
          {formatCop(total)} en diferencias al cuadrar que no supiste a qué se debían. Si descubres
          qué fue, borra la diferencia y cuadra otra vez con el motivo.
        </p>
        <ul className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          {entries.map((txn) => (
            <TransactionRow
              key={txn.id}
              txn={txn}
              category={categories.find((c) => c.id === txn.categoryId)}
              methodName={entityName(txn.source)}
              showDay
              onSelect={onSelect}
            />
          ))}
        </ul>
      </div>
    </Modal>
  );
}

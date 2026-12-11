import { useState } from 'react';
import { useUserCollection } from '../../hooks/useUserCollection';
import { subscribeTransactions } from '../../../data/transactionRepository';
import { unexplainedInMonth } from '../../../domain/unexplained';
import { formatCop } from '../../../lib/currency';
import { currentMonthKey, monthKey } from '../../../lib/date';
import { EditTransactionModal } from '../EditTransactionModal';
import { UnexplainedListModal } from './UnexplainedListModal';
import type { Transaction } from '../../../domain/types';

// "Sin explicar este mes" arriba en Más › Cuentas (D7; Etapa 2, PR 12, hasta que la Etapa 3 la lleve a la
// pestaña Cuentas): la suma de las diferencias al cuadrar con "No sé", faltantes y sobrantes sin
// compensarse. Solo aparece si hay algo. Tocarla lista esos cuadres.
export function UnexplainedSection() {
  const { items: transactions } = useUserCollection<Transaction>(subscribeTransactions);
  const [listOpen, setListOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);

  const month = currentMonthKey();
  const { total, entries } = unexplainedInMonth(transactions, month, (t) => monthKey(t.date));
  if (entries.length === 0 && !editing) return null;

  function openEntry(txn: Transaction) {
    setListOpen(false);
    setEditing(txn);
  }

  return (
    <>
      {entries.length > 0 && (
        <button
          data-track="sin_explicar_abrir"
          type="button"
          onClick={() => setListOpen(true)}
          className="flex w-full items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-left"
        >
          <span className="min-w-0">
            <span className="block font-semibold text-slate-800">🕳️ Sin explicar este mes</span>
            <span className="block text-xs text-slate-500">
              Diferencias al cuadrar que no supiste a qué se debían.
            </span>
          </span>
          <span className="shrink-0 font-semibold text-amber-600">{formatCop(total)}</span>
        </button>
      )}
      {/* Se monta solo abierta: sus suscripciones (cuentas, categorías) no corren de fondo. */}
      {listOpen && (
        <UnexplainedListModal
          open
          entries={entries}
          total={total}
          onSelect={openEntry}
          onClose={() => setListOpen(false)}
        />
      )}
      <EditTransactionModal transaction={editing} onClose={() => setEditing(null)} />
    </>
  );
}

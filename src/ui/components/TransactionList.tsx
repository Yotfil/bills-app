import { useMemo } from 'react';
import { formatCop } from '../../lib/currency';
import { dayKey, formatDayLabel } from '../../lib/date';
import { buildEntityNameLookup } from '../../lib/entityRef';
import { spendExcludedCategoryIds, totalSpend } from '../../domain/reports';
import { TransactionRow } from './TransactionRow';
import type { Category, Transaction } from '../../domain/types';
import type { TransactionListProps } from './TransactionListProps';

// Lista de movimientos agrupada por día con subtotal de gasto (§8.2). Es la vista compartida
// entre el Registro (libro completo) y la pantalla de movimientos de una cuenta/tarjeta: recibe
// los movimientos YA filtrados y solo se encarga de agruparlos y pintarlos.
export function TransactionList({
  transactions,
  categories,
  accounts,
  cards,
  loans,
  onSelect,
}: TransactionListProps) {
  const entityName = useMemo(
    () => buildEntityNameLookup({ accounts, cards, loans }),
    [accounts, cards, loans],
  );

  const categoryById = useMemo(() => {
    const map = new Map<string, Category>();
    categories.forEach((c) => map.set(c.id, c));
    return map;
  }, [categories]);
  // Los costos del banco no son "Gastos" del día (D6).
  const excluded = useMemo(() => spendExcludedCategoryIds(categories), [categories]);

  // Agrupar por día conservando el orden cronológico inverso de la entrada.
  const groups = useMemo(() => {
    const byDay = new Map<string, Transaction[]>();
    for (const txn of transactions) {
      const key = dayKey(txn.date);
      const list = byDay.get(key) ?? [];
      list.push(txn);
      byDay.set(key, list);
    }
    return [...byDay.entries()];
  }, [transactions]);

  return (
    <>
      {groups.map(([key, dayTxns]) => (
        <section key={key} className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-semibold text-slate-400 uppercase">
              {formatDayLabel(dayTxns[0]!.date)}
            </h2>
            <span className="text-xs text-slate-400">
              Gastos: {formatCop(totalSpend(dayTxns, excluded))}
            </span>
          </div>
          <ul className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            {dayTxns.map((txn) => (
              <TransactionRow
                key={txn.id}
                txn={txn}
                category={txn.categoryId ? categoryById.get(txn.categoryId) : undefined}
                methodName={entityName(txn.source ?? txn.destination)}
                onSelect={onSelect}
              />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

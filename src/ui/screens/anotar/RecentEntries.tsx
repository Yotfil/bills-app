import { Link } from 'react-router-dom';
import { TransactionRow } from '../../components/TransactionRow';
import type { RecentEntriesProps } from './RecentEntriesProps';

// "Lo último que anotaste" (CLAUDE.md §16.1; maqueta: `anotar()`): los últimos movimientos, con su
// día, para revisarlos o corregirlos sin salir de Anotar. "Ver todo" lleva al Registro, que hace de
// lista de movimientos hasta la Etapa 3. Sin movimientos no se muestra.
export function RecentEntries({ transactions, categories, nameOf, onSelect }: RecentEntriesProps) {
  if (transactions.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-xs font-semibold text-slate-400 uppercase">Lo último que anotaste</h2>
        <Link
          to="/registro"
          data-track="anotar_ver_todo"
          className="text-xs font-semibold text-slate-500 uppercase"
        >
          Ver todo ›
        </Link>
      </div>
      <ul className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {transactions.map((txn) => (
          <TransactionRow
            key={txn.id}
            txn={txn}
            category={categories.find((c) => c.id === txn.categoryId)}
            methodName={nameOf(txn.source ?? txn.destination)}
            showDay
            onSelect={onSelect}
          />
        ))}
      </ul>
    </section>
  );
}

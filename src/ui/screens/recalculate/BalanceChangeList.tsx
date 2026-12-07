import { balanceChangeLabel, formatLedgerAmount, formatLedgerDifference } from './recalculateView';
import type { BalanceChangeListProps } from './BalanceChangeListProps';

// Los saldos que Recalcular corregiría: lo que dice hoy contra lo que dicen los movimientos.
export function BalanceChangeList({ changes }: BalanceChangeListProps) {
  return (
    <ul className="flex flex-col gap-2">
      {changes.map((change) => (
        <li
          key={`${change.entity.kind}-${change.entity.id}-${change.measure}-${change.currency ?? 'COP'}`}
          className="rounded-xl border border-slate-200 p-3"
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-medium text-slate-800">{change.name}</span>
            <span className="text-right text-xs text-slate-400">{balanceChangeLabel(change)}</span>
          </div>
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-sm">
            <dt className="text-slate-500">Hoy dice</dt>
            <dd className="text-right text-slate-600">
              {formatLedgerAmount(change.current, change.currency)}
            </dd>
            <dt className="text-slate-500">Según tus movimientos</dt>
            <dd className="text-right font-medium text-slate-800">
              {formatLedgerAmount(change.correct, change.currency)}
            </dd>
            <dt className="text-slate-500">Diferencia</dt>
            <dd className="text-right text-amber-600">{formatLedgerDifference(change)}</dd>
          </dl>
        </li>
      ))}
    </ul>
  );
}

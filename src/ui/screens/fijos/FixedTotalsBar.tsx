import { formatCop } from '../../../lib/currency';
import type { FixedTotalsBarProps } from './FixedTotalsBarProps';

// Totales del checklist de fijos (CLAUDE.md §8.3): lo que falta por salir y lo pagado. Sin "Destinado"
// (Etapa 3): lo que falta ya está descontado del disponible real.
export function FixedTotalsBar({ totals }: FixedTotalsBarProps) {
  return (
    <section className="grid grid-cols-2 gap-2 rounded-2xl bg-white p-4 text-center shadow-sm">
      <div>
        <p className="text-xs text-slate-400">Falta por salir</p>
        <p className="mt-0.5 text-sm font-semibold text-slate-700">
          {formatCop(totals.unpaidAmount)}
        </p>
      </div>
      <div>
        <p className="text-xs text-slate-400">Pagado</p>
        <p className="mt-0.5 text-sm font-semibold text-emerald-600">
          {formatCop(totals.paidAmount)}
        </p>
      </div>
    </section>
  );
}

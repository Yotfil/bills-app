import { formatCop } from '../../../lib/currency';
import type { FixedTotalsBarProps } from './FixedTotalsBarProps';

// Totales del checklist de fijos (CLAUDE.md §8.3): lo que falta por salir y lo pagado. "Falta por
// salir" suma los fijos sin pagar (también los que van con tarjeta) y lo que queda del tope de los
// presupuestos de checklist; el disponible real solo descuenta los fijos del mes que salen de cuentas.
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

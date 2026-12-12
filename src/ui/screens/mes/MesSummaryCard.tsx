import { formatCop } from '../../../lib/currency';
import type { MesUnpaidNote } from '../../../domain/mesNote';
import type { MesSummaryCardProps } from './MesSummaryCardProps';

/**
 * La nota de la tarjeta. No repite la de la maqueta ("Lo que falta ya está descontado de tu
 * disponible"): el disponible real solo descuenta lo que sale de cuentas, no lo que va con tarjeta.
 */
function noteText(note: MesUnpaidNote): string {
  if (note.kind === 'all_discounted') return 'Ya está descontado de tu disponible.';
  if (note.kind === 'card_only') return 'Va con tarjeta: no baja tu disponible, sube su deuda.';
  const discounted = `De esto, ${formatCop(note.discounted)} sale de tus cuentas y ya está descontado de tu disponible.`;
  return note.hasCard ? `${discounted} Lo que va con tarjeta sube su deuda.` : discounted;
}

// Tarjeta "Fijos del mes" (§8.3): cuántos van pagados, cuánto falta por salir y qué parte de eso ya
// descuenta el disponible real. "Falta por salir" suma todos los fijos sin pagar, también los que van
// con tarjeta: es lo que queda por pagar, y cuadra con la suma de los grupos de abajo.
export function MesSummaryCard({ totals, note }: MesSummaryCardProps) {
  const { paid, total } = totals.counts;
  const pct = total > 0 ? Math.round((paid / total) * 100) : 0;

  return (
    <section aria-label="Fijos del mes" className="rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs tracking-wide text-slate-400 uppercase">Fijos del mes</p>
          <p className="mt-0.5 text-lg font-semibold text-slate-800">
            {paid} de {total} pagados
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs tracking-wide text-slate-400 uppercase">Falta por salir</p>
          <p className="mt-0.5 text-lg font-semibold text-slate-800">
            {formatCop(totals.unpaidAmount)}
          </p>
        </div>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
      </div>
      {note && <p className="mt-3 text-xs text-slate-500">{noteText(note)}</p>}
    </section>
  );
}

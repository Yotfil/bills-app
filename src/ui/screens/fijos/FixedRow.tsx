import { Eye, EyeOff } from 'lucide-react';
import { formatCop } from '../../../lib/currency';
import type { FixedStatus } from '../../../domain/types';
import type { FixedRowProps } from './FixedRowProps';

// Una obligación fija del mes con su estado y acciones (CLAUDE.md §8.3).
const STATUS_BADGE: Record<FixedStatus, { label: string; className: string }> = {
  pending: { label: 'Pendiente', className: 'bg-slate-100 text-slate-500' },
  allocated: { label: 'Destinado', className: 'bg-amber-100 text-amber-700' },
  paid: { label: 'Pagado', className: 'bg-emerald-100 text-emerald-700' },
};
const NOT_APPLICABLE_BADGE = { label: 'No aplica', className: 'bg-slate-100 text-slate-400' };

export function FixedRow({
  fixed,
  onAllocate,
  onUnallocate,
  onPay,
  onLink,
  onNotApplicable,
  onApplicable,
  onRevert,
  selected = false,
  onToggleSelect,
  muted = false,
  onToggleMute,
  nested = false,
}: FixedRowProps) {
  // "Este mes no aplica" (D12): el estado guardado sigue en 'pending', pero ya no está pendiente.
  const notApplicable = !!fixed.notApplicable && fixed.status !== 'paid';
  const badge = notApplicable ? NOT_APPLICABLE_BADGE : STATUS_BADGE[fixed.status];

  return (
    <li
      className={`rounded-xl border bg-white p-4 ${
        selected ? 'border-slate-800 ring-1 ring-slate-800' : 'border-slate-200'
      } ${nested ? 'ml-5 border-l-4 border-l-slate-200' : ''} ${muted ? 'opacity-50' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-3">
          {onToggleSelect && (
            <input
              type="checkbox"
              checked={selected}
              onChange={onToggleSelect}
              aria-label={`Seleccionar ${fixed.name}`}
              className="mt-0.5 h-5 w-5 shrink-0 accent-slate-800"
            />
          )}
          <div className="min-w-0">
            <p className="truncate font-semibold text-slate-800">{fixed.name}</p>
            <p className="text-sm text-slate-500">
              {/* Si se pagó con un monto real distinto al presupuestado, se muestra el real (§5.3). */}
              {formatCop(fixed.paidAmount ?? fixed.budgetedAmount)}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {onToggleMute && (
            <button
              data-track="fijo_silenciar"
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? `Encender ${fixed.name}` : `Apagar ${fixed.name}`}
              title={muted ? 'Encender (vuelve a contar)' : 'Apagar (no cuenta en Por destinar)'}
              className="text-slate-400 hover:text-slate-600"
            >
              {muted ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          )}
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${badge.className}`}>
            {badge.label}
          </span>
        </div>
      </div>

      {notApplicable && (
        <button
          data-track="fijo_si_aplica"
          type="button"
          onClick={onApplicable}
          className="mt-3 w-full rounded-lg border border-slate-300 py-2 text-sm text-slate-500"
        >
          Este mes sí aplica
        </button>
      )}

      {fixed.status !== 'paid' && !notApplicable && (
        <div className="mt-3 flex gap-2">
          {fixed.status === 'pending' && (
            <button
              data-track="fijo_destinar"
              type="button"
              onClick={onAllocate}
              className="flex-1 rounded-lg border border-amber-300 py-2 text-sm font-medium text-amber-700"
            >
              Destinar
            </button>
          )}
          {fixed.status === 'allocated' && (
            <button
              data-track="fijo_deshacer_destinar"
              type="button"
              onClick={onUnallocate}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-500"
            >
              Deshacer
            </button>
          )}
          <button
            data-track="fijo_pagar"
            type="button"
            onClick={onPay}
            className="flex-1 rounded-lg bg-slate-800 py-2 text-sm font-medium text-white"
          >
            Pagar
          </button>
        </div>
      )}

      {fixed.status !== 'paid' && !notApplicable && (
        // "Ya lo anoté" (D2): si ya se anotó el pago a mano, se enlaza con ese movimiento en vez de
        // crear otro (antes "Ya estaba pagado (sin movimiento)", que no dejaba respaldo). "Este mes no
        // aplica" (D12): no se cobra este mes o lo pagó otra persona; sale de pendientes.
        <div className="mt-2 flex justify-center gap-4 text-xs text-slate-400">
          <button
            data-track="fijo_ya_lo_anote"
            type="button"
            onClick={onLink}
            className="px-2 py-1.5 underline"
          >
            Ya lo anoté
          </button>
          <button
            data-track="fijo_no_aplica"
            type="button"
            onClick={onNotApplicable}
            className="px-2 py-1.5 underline"
          >
            Este mes no aplica
          </button>
        </div>
      )}

      {fixed.status === 'paid' && (
        // Deshacer: si la app creó el movimiento, devuelve el dinero a su origen; si se enlazó con "Ya lo
        // anoté", lo desenlaza y lo conserva; si no hubo movimiento, solo vuelve a pendiente.
        <button
          data-track="fijo_deshacer_pago"
          type="button"
          onClick={onRevert}
          className="mt-2 w-full text-center text-xs text-slate-400 underline"
        >
          Deshacer pago
        </button>
      )}
    </li>
  );
}

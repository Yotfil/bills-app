import { Modal } from '../../components/Modal';
import { formatCop } from '../../../lib/currency';
import type { FixedActionsSheetProps } from './FixedActionsSheetProps';

const secondaryClass = 'w-full rounded-xl border border-slate-300 py-2.5 text-sm text-slate-600';

// Hoja con las acciones de un fijo del mes (D21), que se abre al tocarlo en Mes. Lo que ofrece depende
// de su estado: sin pagar → pagar, "Ya lo anoté" (D2), "Este mes no aplica" (D12) y "Eliminar del mes";
// no aplica → "sí aplica" y "Eliminar del mes"; pagado → solo "Deshacer pago" (un pagado no se elimina,
// D11). Las acciones conservan los ids de registro de uso que tenían en la fila de Fijos.
export function FixedActionsSheet({
  fixed,
  methodLabel,
  onClose,
  onPay,
  onLink,
  onNotApplicable,
  onApplicable,
  onRevert,
  onDelete,
}: FixedActionsSheetProps) {
  if (!fixed) return null;

  const paid = fixed.status === 'paid';
  // "Este mes no aplica" guarda el estado en 'pending', pero ya no está pendiente.
  const notApplicable = !!fixed.notApplicable && !paid;
  const unpaid = !paid && !notApplicable;
  const state = paid ? 'Pagado' : notApplicable ? 'No aplica este mes' : 'Sin pagar';

  return (
    <Modal open title={fixed.name} onClose={onClose}>
      <div className="flex flex-col gap-2">
        <p className="text-2xl font-bold text-slate-800">
          {/* Si se pagó con un monto distinto al presupuestado, se muestra el real (§5.3). */}
          {formatCop(paid ? (fixed.paidAmount ?? fixed.budgetedAmount) : fixed.budgetedAmount)}
        </p>
        <p className="mb-2 text-sm text-slate-500">
          {state} · {methodLabel}
        </p>

        {unpaid && (
          <>
            <button
              data-track="fijo_pagar"
              type="button"
              onClick={() => onPay(fixed)}
              className="w-full rounded-xl bg-slate-800 py-3 text-sm font-medium text-white"
            >
              Pagar
            </button>
            <button
              data-track="fijo_ya_lo_anote"
              type="button"
              onClick={() => onLink(fixed)}
              className={secondaryClass}
            >
              Ya lo anoté
            </button>
            <button
              data-track="fijo_no_aplica"
              type="button"
              onClick={() => onNotApplicable(fixed)}
              className={secondaryClass}
            >
              Este mes no aplica
            </button>
          </>
        )}

        {notApplicable && (
          <button
            data-track="fijo_si_aplica"
            type="button"
            onClick={() => onApplicable(fixed)}
            className={secondaryClass}
          >
            Este mes sí aplica
          </button>
        )}

        {paid && (
          // Deshacer: si la app creó el movimiento, devuelve el dinero a su origen; si se enlazó con "Ya
          // lo anoté", lo desenlaza y lo conserva; si no hubo movimiento, solo vuelve a pendiente.
          <button
            data-track="fijo_deshacer_pago"
            type="button"
            onClick={() => onRevert(fixed)}
            className={secondaryClass}
          >
            Deshacer pago
          </button>
        )}

        {!paid && (
          <button
            data-track="fijo_eliminar_del_mes"
            type="button"
            onClick={() => onDelete(fixed)}
            className="mt-1 w-full py-2 text-sm text-red-600 underline"
          >
            Eliminar del mes
          </button>
        )}
      </div>
    </Modal>
  );
}

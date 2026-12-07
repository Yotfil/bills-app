import { Modal } from '../../components/Modal';
import { Button } from '../../components/Button';
import { BalanceChangeList } from './BalanceChangeList';
import { FixedAuditList } from './FixedAuditList';
import { countLabel } from './recalculateView';
import type { RecalculatePreviewModalProps } from './RecalculatePreviewModalProps';

// Vista previa de "Recalcular saldos" (Etapa 2, PR 6): qué saldos cambiarían, antes de escribir nada, y
// el diagnóstico de los pagos de fijos. Solo se escribe si el dueño confirma.
export function RecalculatePreviewModal({
  preview,
  busy,
  error,
  notice,
  onApply,
  onClose,
}: RecalculatePreviewModalProps) {
  if (!preview) return null;
  const { plan, audit } = preview;
  const hasChanges = plan.changes.length > 0;
  const hasWrites = plan.patches.length > 0;

  return (
    <Modal open title="Recalcular saldos" onClose={onClose}>
      {notice && <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-700">{notice}</p>}

      {hasChanges ? (
        <>
          <p className="mb-3 text-sm text-slate-600">
            Según tus movimientos, {countLabel(plan.changes.length, 'saldo está', 'saldos están')}{' '}
            desfasado{plan.changes.length === 1 ? '' : 's'}:
          </p>
          <BalanceChangeList changes={plan.changes} />
        </>
      ) : (
        <p className="text-sm text-emerald-600">
          Todo cuadra: tus saldos coinciden con tus movimientos.
        </p>
      )}

      {plan.seedBackfills > 0 && (
        <p className="mt-3 text-xs text-slate-400">
          También se guardará el punto de partida de{' '}
          {countLabel(plan.seedBackfills, 'saldo que no lo tenía', 'saldos que no lo tenían')}, para
          revisarlos mejor la próxima vez. No cambia ningún saldo.
        </p>
      )}
      {hasWrites && (
        <p className="mt-2 text-xs text-slate-400">
          Antes de corregir se guarda una copia de los valores actuales.
        </p>
      )}

      <FixedAuditList audit={audit} />

      {error && <p className="mt-4 text-sm text-rose-600">{error}</p>}

      <div className="mt-5 flex flex-col gap-2">
        {hasWrites ? (
          <>
            <button
              data-track="recalcular_corregir"
              type="button"
              onClick={onApply}
              disabled={busy}
              className="rounded-xl bg-slate-800 py-3 font-medium text-white disabled:opacity-50"
            >
              {busy
                ? 'Corrigiendo…'
                : hasChanges
                  ? `Corregir ${countLabel(plan.changes.length, 'saldo', 'saldos')}`
                  : 'Guardar punto de partida'}
            </button>
            <button
              data-track="recalcular_cancelar"
              type="button"
              onClick={onClose}
              disabled={busy}
              className="rounded-xl border border-slate-300 bg-white py-3 font-medium text-slate-700 disabled:opacity-50"
            >
              Cancelar
            </button>
          </>
        ) : (
          <Button onClick={onClose}>Listo</Button>
        )}
      </div>
    </Modal>
  );
}

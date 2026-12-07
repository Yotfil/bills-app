import { useState } from 'react';
import { Modal } from '../../components/Modal';
import { useAsyncAction } from '../../hooks/useAsyncAction';
import { formatCop } from '../../../lib/currency';
import { formatDayLabel } from '../../../lib/date';
import { fixedLinkCandidates } from '../../../domain/fixedLinkCandidates';
import type { LinkFixedModalProps } from './LinkFixedModalProps';

/** Nombre del mes 'YYYY-MM' en minúscula, p.ej. "diciembre". */
function monthName(month: string): string {
  const [year, m] = month.split('-').map(Number);
  return new Date(year ?? 1970, (m ?? 1) - 1, 1).toLocaleDateString('es-CO', { month: 'long' });
}

// "Ya lo anoté" (D2, Etapa 2, PR 5): el dueño elige el movimiento con el que ya pagó el fijo y quedan
// enlazados. Reemplaza a "Ya estaba pagado (sin movimiento)". No crea otro movimiento ni mueve saldos.
// Quien lo monta le pone `key` por fijo, para que la elección no pase de un fijo a otro.
export function LinkFixedModal({
  open,
  fixed,
  transactions,
  accounts,
  methodLabel,
  onClose,
  onConfirm,
}: LinkFixedModalProps) {
  const [chosenId, setChosenId] = useState<string | null>(null);
  const { busy, error, run } = useAsyncAction();
  if (!fixed) return null;

  const candidates = fixedLinkCandidates(fixed, transactions, accounts);
  const chosen = candidates.find((t) => t.id === chosenId) ?? null;
  const kind = fixed.payKind === 'debt_payment' ? 'abonos' : 'gastos';

  async function handleLink() {
    if (!chosen) return;
    const ok = await run(() => onConfirm(chosen));
    if (ok) onClose();
  }

  return (
    <Modal open={open} title={`Ya lo anoté: ${fixed.name}`} onClose={onClose}>
      <p className="mb-3 text-sm text-slate-500">
        Elige el movimiento con el que ya pagaste este fijo. Queda pagado con él, sin crear otro ni
        mover saldos.
      </p>

      {candidates.length === 0 ? (
        <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-500">
          No hay {kind} de {monthName(fixed.month)} sin enlazar. Anótalo primero, o usa Pagar.
        </p>
      ) : (
        <ul
          role="radiogroup"
          aria-label="Movimiento con el que pagaste este fijo"
          className="flex max-h-72 flex-col gap-2 overflow-y-auto"
        >
          {candidates.map((t) => (
            <li key={t.id}>
              <label
                className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 ${
                  chosenId === t.id ? 'border-slate-800 bg-slate-50' : 'border-slate-200'
                }`}
              >
                <input
                  type="radio"
                  name="movimiento"
                  checked={chosenId === t.id}
                  onChange={() => setChosenId(t.id)}
                  className="h-4 w-4 shrink-0 accent-slate-800"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-800">
                    {t.concept}
                  </span>
                  <span className="block text-xs text-slate-400">
                    {formatDayLabel(t.date)}
                    {t.source ? ` · ${methodLabel(t.source)}` : ''}
                  </span>
                </span>
                <span className="shrink-0 text-sm font-semibold text-slate-700">
                  {formatCop(t.amount)}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      )}

      <button
        data-track="fijo_enlazar"
        type="button"
        onClick={() => void handleLink()}
        disabled={busy || !chosen}
        className="mt-4 w-full rounded-xl bg-slate-800 py-3 font-medium text-white disabled:opacity-50"
      >
        Enlazar
      </button>
    </Modal>
  );
}

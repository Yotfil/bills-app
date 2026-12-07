import { useState } from 'react';
import { useSessionStore } from '../../store/sessionStore';
import {
  applyRecalculation,
  previewRecalculation,
  type RecalculationPreview,
} from '../../data/recalculationService';
import { track } from '../../data/usageTracker';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { RecalculatePreviewModal } from './recalculate/RecalculatePreviewModal';
import { countLabel } from './recalculate/recalculateView';

// Botón de mantenimiento (CLAUDE.md §9.3; Etapa 2, PR 6): compara los saldos de cuentas, tarjetas y
// créditos (en pesos y en divisa) con lo que dicen sus movimientos. Primero muestra qué cambiaría y el
// diagnóstico de pagos de fijos; solo escribe si el dueño confirma. Normalmente todo cuadra.

/** Registro de uso: solo conteos (§5.12). */
function trackPreview(preview: RecalculationPreview): void {
  const { plan, audit } = preview;
  track('recalculate_preview', {
    changes: plan.changes.length,
    backfills: plan.seedBackfills,
    duplicates: audit.duplicatePayments.length,
    orphans: audit.orphanPayments.length,
    missing: audit.missingPayments.length,
    repeated: audit.repeatedFixeds.length,
  });
}

const STALE_NOTICE =
  'Tus saldos cambiaron mientras revisabas y no se corrigió nada. Esto es lo nuevo: revísalo otra vez.';

/** El resumen que queda bajo el botón después de corregir. */
function resultText(preview: RecalculationPreview): string {
  const { changes } = preview.plan;
  if (changes.length === 0) return 'Listo: quedó guardado el punto de partida de tus saldos.';
  return `Listo: se ${changes.length === 1 ? 'corrigió' : 'corrigieron'} ${countLabel(changes.length, 'saldo', 'saldos')}.`;
}

export function RecalculateBalancesButton() {
  const uid = useSessionStore((s) => s.user?.uid);
  const review = useAsyncAction();
  const apply = useAsyncAction();
  const [preview, setPreview] = useState<RecalculationPreview | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  async function loadPreview(): Promise<void> {
    if (!uid) return;
    const fresh = await previewRecalculation(uid);
    trackPreview(fresh);
    setPreview(fresh);
  }

  async function handleReview() {
    setResult(null);
    setNotice(null);
    const ok = await review.run(loadPreview);
    if (ok === false) track('recalculate_error', { step: 'preview' });
  }

  async function handleApply() {
    if (!uid || !preview) return;
    const current = preview;
    const ok = await apply.run(async () => {
      const outcome = await applyRecalculation(uid, current.plan);
      if (outcome === 'stale') {
        // Algo movió los saldos entre la vista previa y la confirmación: no se escribió nada. Se
        // muestra lo nuevo para que el dueño lo vea antes de corregir.
        track('recalculate_stale');
        await loadPreview();
        setNotice(STALE_NOTICE); // solo si de verdad se pudo mostrar lo nuevo
        return;
      }
      // Misma forma que antes del PR 6 (cuántos saldos se corrigieron), pero solo cuando de verdad se
      // corrigió alguno: en la línea base `corrections: 0` significa "revisé y todo cuadraba", y guardar
      // solo puntos de partida no es eso (ya queda en `recalculate_preview`, como `backfills`).
      const corrections = current.plan.changes.length;
      if (corrections > 0) track('recalculate', { corrections });
      setPreview(null);
      setNotice(null);
      setResult(resultText(current));
    });
    if (ok === false) track('recalculate_error', { step: 'apply' });
  }

  function handleClose() {
    if (apply.busy) return; // corrigiendo: el resultado llega solo
    setPreview(null);
    setNotice(null);
    apply.setError(null);
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="font-medium text-slate-800">Recalcular saldos</p>
      <p className="mt-1 text-xs text-slate-400">
        Compara los saldos de cuentas, tarjetas y créditos con tus movimientos y te muestra qué
        cambiaría antes de corregir. Úsalo si algún saldo se ve desfasado.
      </p>

      <button
        data-track="recalcular_saldos"
        type="button"
        onClick={() => void handleReview()}
        disabled={!uid || review.busy}
        className="mt-3 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-50"
      >
        {review.busy ? 'Revisando…' : 'Recalcular saldos'}
      </button>

      {result && <p className="mt-3 text-sm text-emerald-600">{result}</p>}
      {review.error && (
        <p className="mt-3 text-sm text-rose-600">No se pudo revisar: {review.error}</p>
      )}

      <RecalculatePreviewModal
        preview={preview}
        busy={apply.busy}
        error={apply.error}
        notice={notice}
        onApply={() => void handleApply()}
        onClose={handleClose}
      />
    </div>
  );
}

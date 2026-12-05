import { useState, type FormEvent } from 'react';
import { MoneyInput } from './MoneyInput';
import { useAntojoCap } from '../hooks/useAntojoCap';
import { useToastStore } from '../../store/toastStore';
import { track } from '../../data/usageTracker';
import { DEFAULT_ANTOJO_MAX, isValidAntojoCap } from '../../domain/antojo';
import { amountBucket } from '../../domain/usage';
import { formatCop } from '../../lib/currency';
import { describeError } from '../../lib/firebaseError';

// Ajustes › Antojos (CLAUDE.md §16.1): el tope POR COMPRA bajo el cual Anotar sugiere "antojo". Es
// distinto del tope MENSUAL de antojos (Fijos › Presupuestos). Guardar no espera al servidor: el
// cambio ya rige en el dispositivo y, si el servidor lo rechaza, el aviso de error lo dice.
export function AntojoCapSection() {
  const { cap, isCustom, setCap } = useAntojoCap();
  const show = useToastStore((s) => s.show);
  // null = sin editar: el campo muestra el tope vigente (que llega cuando cargan los ajustes).
  const [draft, setDraft] = useState<string | null>(null);

  const value = draft ?? String(cap);
  const parsed = Number(value);
  const canSave = isValidAntojoCap(parsed) && parsed !== cap;

  function save(next: number | null, confirmation: string) {
    setDraft(null);
    show(confirmation);
    setCap(next).catch((err: unknown) => {
      show(`No se pudo guardar el tope de antojo: ${describeError(err)}`, { tone: 'error' });
    });
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSave) return;
    // Del monto solo se registra el rango (§5.12).
    track('antojo_cap_set', { bucket: amountBucket(parsed) });
    save(parsed, `Listo: se sugiere antojo hasta ${formatCop(parsed)}`);
  }

  function handleReset() {
    track('antojo_cap_set', { reset: true });
    save(null, `Listo: el tope de antojo vuelve a ${formatCop(DEFAULT_ANTOJO_MAX)}`);
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-sm font-medium text-slate-800">🐜 Antojos</p>
      <p className="text-xs text-slate-400">
        Al anotar, una compra de hasta {formatCop(cap)} se sugiere como antojo. Si un concepto ya
        sabes que no lo es, la app lo recuerda.
      </p>
      <div className="mt-3 flex gap-2">
        <MoneyInput
          aria-label="Tope por compra para sugerir antojo"
          value={value}
          onChange={setDraft}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-500"
        />
        <button
          type="submit"
          data-track="ajustes_antojo_guardar"
          disabled={!canSave}
          className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          Guardar
        </button>
      </div>
      {isCustom && (
        <button
          type="button"
          data-track="ajustes_antojo_restablecer"
          onClick={handleReset}
          className="mt-2 text-xs text-slate-400 underline"
        >
          Volver a {formatCop(DEFAULT_ANTOJO_MAX)}
        </button>
      )}
      <p className="mt-2 text-xs text-slate-400">
        No es el tope mensual de antojos: ese se ajusta en Fijos › Presupuestos.
      </p>
    </form>
  );
}

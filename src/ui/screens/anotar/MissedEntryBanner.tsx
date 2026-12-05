import type { MissedEntryBannerProps } from './MissedEntryBannerProps';

// Recordatorio dentro de la app (CLAUDE.md §16.1; maqueta: `anotar()`): "Ayer no anotaste nada.
// ¿Te pones al día?". Calma, no culpa: un toque lleva a anotar lo de ayer y otro lo cierra por ese
// día si de verdad no hubo gastos. Cuándo mostrarlo lo decide el dominio (`missedEntriesOn`).
export function MissedEntryBanner({ onCatchUp, onDismiss }: MissedEntryBannerProps) {
  return (
    <div className="flex items-center gap-1 rounded-2xl bg-white py-1 pr-1 pl-3 shadow-sm">
      <button
        type="button"
        data-track="anotar_aviso_al_dia"
        onClick={onCatchUp}
        className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-sm text-slate-700"
      >
        <span aria-hidden="true">🌙</span>
        <span className="flex-1">Ayer no anotaste nada. ¿Te pones al día?</span>
        <span className="shrink-0 font-semibold text-slate-800">Anotar ›</span>
      </button>
      <button
        type="button"
        data-track="anotar_aviso_cerrar"
        aria-label="No gasté nada"
        title="No gasté nada"
        onClick={onDismiss}
        className="shrink-0 rounded-full px-2.5 py-2 text-slate-400"
      >
        ✕
      </button>
    </div>
  );
}

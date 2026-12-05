import type { AntojoChipProps } from './AntojoChipProps';

// "Antojo" (CLAUDE.md §16.1): la etiqueta `hormiga` de siempre con el nombre nuevo. La app la
// sugiere sola en compras baratas o si el concepto ya fue antojo; el dueño la quita o la pone.
export function AntojoChip({ active, suggested, onToggle }: AntojoChipProps) {
  return (
    <button
      type="button"
      data-field="hormiga"
      data-track="anotar_antojo"
      aria-pressed={active}
      onClick={() => onToggle(!active)}
      className={`rounded-full border px-3 py-1.5 text-sm ${
        active
          ? 'border-amber-400 bg-amber-50 text-amber-800'
          : 'border-slate-200 bg-white text-slate-600'
      }`}
    >
      🐜 Antojo{suggested && <span className="ml-1 text-xs opacity-70">sugerido</span>}
    </button>
  );
}

import { formatCop } from '../../../lib/currency';
import type { FrequentChipsProps } from './FrequentChipsProps';

// "Tus frecuentes" (CLAUDE.md §16.1): los conceptos que el dueño más repite. Un toque llena el
// formulario, pero NO guarda: los montos no son fijos y el dueño confirma.
export function FrequentChips({ items, iconOf, onPick }: FrequentChipsProps) {
  if (items.length === 0) return null;
  return (
    <div data-field="frequent" className="flex flex-col gap-1.5">
      <span className="text-xs text-slate-400">Tus frecuentes</span>
      <div className="flex flex-wrap gap-2">
        {items.map((entry) => (
          <button
            key={entry.key}
            type="button"
            data-track="anotar_frecuente"
            onClick={() => onPick(entry)}
            className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700"
          >
            {iconOf(entry.categoryId)} {entry.concept}
            {entry.amount !== null && (
              <span className="ml-1 text-xs text-slate-400">{formatCop(entry.amount)}</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

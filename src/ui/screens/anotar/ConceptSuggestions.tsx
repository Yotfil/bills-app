import { formatCop } from '../../../lib/currency';
import type { ConceptSuggestionsProps } from './ConceptSuggestionsProps';

// Coincidencias mientras el dueño escribe el concepto (CLAUDE.md §16.1). Muestran lo de la última
// vez; un toque llena el formulario igual que un frecuente (sin guardar).
export function ConceptSuggestions({
  items,
  iconOf,
  categoryNameOf,
  refLabelOf,
  onPick,
}: ConceptSuggestionsProps) {
  if (items.length === 0) return null;
  return (
    <ul data-field="suggestion" className="flex flex-col gap-1">
      {items.map((entry) => {
        const detail = [categoryNameOf(entry.categoryId), refLabelOf(entry.source)]
          .filter(Boolean)
          .join(' · ');
        return (
          <li key={entry.key}>
            <button
              type="button"
              data-track="anotar_sugerencia"
              onClick={() => onPick(entry)}
              className="flex w-full items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-left text-sm"
            >
              <span>{iconOf(entry.categoryId)}</span>
              <span className="min-w-0 flex-1 truncate text-slate-500">
                <b className="font-semibold text-slate-800">{entry.concept}</b> · {detail}
              </span>
              {entry.amount !== null && (
                <span className="text-slate-600 tabular-nums">{formatCop(entry.amount)}</span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

import { useState } from 'react';
import type { CategoryPickerProps } from './CategoryPickerProps';

// Cuántas categorías se ven sin abrir "Más" (maqueta: 4 + "Más").
const VISIBLE = 4;

// Categorías del gasto, las más usadas primero (CLAUDE.md §16.1). Si la elegida no está entre las
// visibles (p.ej. la puso la memoria de un concepto), ocupa el último lugar para que se vea.
export function CategoryPicker({ categories, value, onChange }: CategoryPickerProps) {
  const [showAll, setShowAll] = useState(false);
  let shown = showAll ? categories : categories.slice(0, VISIBLE);
  const selected = categories.find((category) => category.id === value);
  if (selected && !shown.includes(selected)) shown = [...shown.slice(0, VISIBLE - 1), selected];

  const cell = 'flex flex-col items-center gap-0.5 rounded-xl border px-1 py-2 text-xs';
  return (
    <div data-field="category" className="grid grid-cols-5 gap-2">
      {shown.map((category) => {
        const active = category.id === value;
        return (
          <button
            key={category.id}
            type="button"
            data-track="anotar_categoria"
            aria-pressed={active}
            onClick={() => onChange(category.id)}
            className={`${cell} ${active ? 'border-slate-800 bg-slate-100' : 'border-slate-200 bg-white'}`}
          >
            <span className="text-lg">{category.icon}</span>
            <span className="w-full truncate text-center text-slate-600">{category.name}</span>
          </button>
        );
      })}
      {categories.length > VISIBLE && (
        <button
          type="button"
          // Campo propio: abrir la lista no es "cambiar de categoría" en la métrica de dudas.
          data-field="category_more"
          data-track="anotar_mas_categorias"
          aria-expanded={showAll}
          onClick={() => setShowAll((open) => !open)}
          className={`${cell} border-dashed border-slate-300 bg-white`}
        >
          <span className="text-lg text-slate-500">{showAll ? '⌃' : '⋯'}</span>
          <span className="text-slate-600">{showAll ? 'Menos' : 'Más'}</span>
        </button>
      )}
    </div>
  );
}

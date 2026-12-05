import type { DaysAgo } from '../../../domain/quickEntry';
import type { DateOffsetChipsProps } from './DateOffsetChipsProps';

const OPTIONS: { value: DaysAgo; label: string }[] = [
  { value: 0, label: 'Hoy' },
  { value: 1, label: 'Ayer' },
  { value: 2, label: 'Anteayer' },
];

// Fecha rápida para ponerse al día (CLAUDE.md §16.1). Se queda fija al guardar; una fecha más vieja
// se anota desde "Más opciones".
export function DateOffsetChips({ value, onChange }: DateOffsetChipsProps) {
  return (
    <div data-field="date" className="flex gap-1.5">
      {OPTIONS.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            data-track="anotar_fecha"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`rounded-full border px-3 py-1.5 text-sm ${
              active
                ? 'border-slate-800 bg-slate-800 text-white'
                : 'border-slate-200 bg-white text-slate-600'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

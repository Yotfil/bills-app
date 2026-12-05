import { refToValue, valueToRef } from '../../../lib/entityRef';
import type { RefSelectChipProps } from './RefSelectChipProps';

// Medio de pago (o cuenta/deuda) como chip. La maqueta lo rotaba con cada toque; con varias cuentas y
// tarjetas eso no sirve, así que es un selector nativo con aspecto de chip: en el celular abre la
// lista del sistema y se elige de un toque.
export function RefSelectChip({ label, field, value, options, onChange }: RefSelectChipProps) {
  const selected = options.find((option) => refToValue(option.ref) === refToValue(value));
  return (
    <label
      data-field={field}
      className={`relative flex min-w-0 flex-1 flex-col rounded-xl border px-3 py-1.5 ${
        selected ? 'border-slate-200 bg-white' : 'border-amber-300 bg-amber-50'
      }`}
    >
      <span className="text-[11px] text-slate-400">{label}</span>
      <span className="truncate text-sm font-medium text-slate-800">
        {selected?.label ?? 'Elegir…'}
      </span>
      <select
        aria-label={label}
        value={refToValue(selected?.ref ?? null)}
        onChange={(e) => onChange(valueToRef(e.target.value))}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        <option value="" disabled>
          Elegir…
        </option>
        {options.map((option) => (
          <option key={refToValue(option.ref)} value={refToValue(option.ref)}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

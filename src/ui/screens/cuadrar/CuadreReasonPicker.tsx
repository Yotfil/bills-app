import { cuadreReasonLabel } from './cuadreTexts';
import type { CuadreReasonPickerProps } from './CuadreReasonPickerProps';

// Los motivos de un cuadre (D5) como botones de ancho completo y selección única, como en la maqueta.
// Ninguno viene marcado: el dueño elige a qué se debió la diferencia.
export function CuadreReasonPicker({ kind, reasons, value, onChange }: CuadreReasonPickerProps) {
  return (
    <div role="radiogroup" aria-label="¿Qué fue?" className="flex flex-col gap-2">
      {reasons.map((reason) => {
        const selected = value === reason;
        return (
          <button
            key={reason}
            // Nombre fijo por motivo (§5.12): sale de una lista cerrada, nunca de datos del dueño.
            data-track={`cuadrar_motivo_${reason}`}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(reason)}
            className={
              selected
                ? 'rounded-xl bg-slate-800 px-4 py-3 text-left font-medium text-white'
                : 'rounded-xl border border-slate-300 px-4 py-3 text-left font-medium text-slate-700 hover:bg-slate-50'
            }
          >
            {cuadreReasonLabel(kind, reason)}
          </button>
        );
      })}
    </div>
  );
}

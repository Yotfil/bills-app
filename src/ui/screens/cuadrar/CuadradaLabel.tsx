import { daysSinceCuadre } from '../../../domain/cuadrar';
import { cuadradaLabel } from './cuadreTexts';
import type { CuadradaLabelProps } from './CuadradaLabelProps';

// "Cuadrada hace N días" bajo una cuenta, tarjeta o crédito (Etapa 2, PR 11): recuerda cuándo se revisó
// contra el banco por última vez. Se calcula al pintar, contra el día de hoy.
export function CuadradaLabel({ kind, cuadradaAt }: CuadradaLabelProps) {
  const days = daysSinceCuadre(cuadradaAt ? cuadradaAt.toDate() : null, new Date());
  return <p className="text-xs text-slate-400">{cuadradaLabel(days, kind)}</p>;
}

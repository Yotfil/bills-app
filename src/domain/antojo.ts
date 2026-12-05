// "Antojo" (CLAUDE.md §16.1): compra barata por impulso. Es la misma etiqueta `hormiga` de §5.8,
// con otro nombre para el dueño. Lógica PURA.
//
// No es el tope MENSUAL de gasto hormiga (`hormigaCap.ts`, cuánto se permite gastar en antojos al
// mes): este es un tope POR COMPRA que solo sirve para SUGERIR la etiqueta al anotar.
import type { AntojoSuggestionInput } from './AntojoSuggestionInput';

export type { AntojoSuggestionInput } from './AntojoSuggestionInput';

/** Tope por compra por defecto (decisión del dueño, ajustable en Ajustes). */
export const DEFAULT_ANTOJO_MAX = 15_000;

/**
 * ¿Sugerir "antojo"? Lo aprendido del concepto manda (si la última vez lo fue, lo es); si el
 * concepto es nuevo, se sugiere cuando el monto no pasa del tope por compra.
 */
export function suggestAntojo({ amount, cap, remembered }: AntojoSuggestionInput): boolean {
  if (remembered !== null) return remembered;
  return amount > 0 && amount <= cap;
}

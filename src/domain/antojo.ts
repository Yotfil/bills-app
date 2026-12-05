// "Antojo" (CLAUDE.md §16.1): compra barata por impulso. Es la misma etiqueta `hormiga` de §5.8,
// con otro nombre para el dueño. Lógica PURA.
//
// No es el tope MENSUAL de gasto hormiga (`hormigaCap.ts`, cuánto se permite gastar en antojos al
// mes): este es un tope POR COMPRA que solo sirve para SUGERIR la etiqueta al anotar.
import type { AntojoSuggestionInput } from './AntojoSuggestionInput';

export type { AntojoSuggestionInput } from './AntojoSuggestionInput';

/** Tope por compra por defecto (decisión del dueño, ajustable en Ajustes). */
export const DEFAULT_ANTOJO_MAX = 15_000;

/** ¿Sirve como tope por compra? Pesos enteros mayores que cero (los montos de la app son enteros). */
export function isValidAntojoCap(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/**
 * Tope por compra vigente: el que el dueño guardó en Ajustes (`UserSettings.antojoMaxPerPurchase`) o,
 * si no lo ha cambiado (o lo guardado no sirve), el de por defecto. Así un dato raro en el documento
 * nunca apaga ni dispara la sugerencia.
 */
export function resolveAntojoCap(stored: number | null | undefined): number {
  return isValidAntojoCap(stored) ? stored : DEFAULT_ANTOJO_MAX;
}

/**
 * ¿Sugerir "antojo"? Lo aprendido del concepto manda (si la última vez lo fue, lo es); si el
 * concepto es nuevo, se sugiere cuando el monto no pasa del tope por compra.
 */
export function suggestAntojo({ amount, cap, remembered }: AntojoSuggestionInput): boolean {
  if (remembered !== null) return remembered;
  return amount > 0 && amount <= cap;
}

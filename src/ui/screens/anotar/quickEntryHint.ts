import type { QuickEntryBlocker, QuickEntryState } from '../../../domain/quickEntry';

const DAY_NAMES = ['hoy', 'ayer', 'anteayer'] as const;

/**
 * La línea de ayuda bajo "Guardar" (maqueta: `refreshForm`). Explica por qué no se puede guardar
 * cuando no es obvio (faltan cuentas), recuerda que transferir o abonar no es gasto y avisa que una
 * fecha pasada se queda fija mientras se anotan varios.
 */
export function quickEntryHint(
  state: QuickEntryState,
  blocker: QuickEntryBlocker | null,
): string | null {
  if (blocker === 'same_account') return 'Elige dos cuentas distintas';
  // El monto y la categoría están a la vista; un medio que falta, no siempre (se avisa ya con monto).
  if (blocker === 'source') {
    return state.type === 'expense' ? 'Elige el medio de pago' : 'Elige de qué cuenta sale';
  }
  if (blocker === 'destination') {
    return state.type === 'debt_payment' ? 'Elige qué deuda abonas' : 'Elige a qué cuenta llega';
  }
  if (state.type === 'transfer') return 'No cuenta como gasto: solo mueve plata entre tus cuentas';
  if (state.type === 'debt_payment') return 'No cuenta como gasto: baja la cuenta y baja la deuda';
  if (state.daysAgo > 0) {
    return `Anotando en ${DAY_NAMES[state.daysAgo]}: la fecha se queda fija hasta que la cambies`;
  }
  return null;
}

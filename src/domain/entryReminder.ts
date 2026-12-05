// Recordatorio dentro de la app (CLAUDE.md §16.1): "Ayer no anotaste nada. ¿Te pones al día?".
// Lógica PURA.
import type { TransactionDraft } from './types';

/**
 * ¿Lo anotó el dueño? Los pagos de fijos (incluidos los que se cobran solos) y los ajustes de
 * reconciliación los genera la app: no cuentan como "anotar".
 */
function isManualEntry(txn: TransactionDraft): boolean {
  return txn.type !== 'adjustment' && txn.fixedMonthlyId === null;
}

/**
 * `true` si el día `day` ('YYYY-MM-DD') no tiene nada anotado a mano. No avisa a quien aún no ha
 * anotado nada ANTES de ese día (cuenta nueva: no hay hábito que recordar). `dayOf` da el día de
 * cada movimiento; llega como función para no acoplar el dominio a `Timestamp`.
 */
export function missedEntriesOn(
  transactions: TransactionDraft[],
  day: string,
  dayOf: (txn: TransactionDraft) => string,
): boolean {
  const manualDays = transactions.filter(isManualEntry).map(dayOf);
  const hasHistory = manualDays.some((d) => d < day);
  return hasHistory && !manualDays.includes(day);
}

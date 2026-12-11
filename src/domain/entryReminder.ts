// Recordatorio dentro de la app (CLAUDE.md §16.1): "Ayer no anotaste nada. ¿Te pones al día?".
// Lógica PURA.
import type { TransactionDraft } from './types';

/**
 * ¿Lo anotó el dueño? Los pagos de fijos (incluidos los que se cobran solos) y los ajustes de
 * reconciliación los genera la app, y los movimientos de un cuadre tampoco: no cuentan como "anotar". Un movimiento que el dueño anotó y luego
 * enlazó a un fijo con "Ya lo anoté" (`fixedLinkedByOwner`) sí cuenta: lo escribió él.
 */
function isManualEntry(txn: TransactionDraft): boolean {
  // Cuadrar no es anotar (decisión del dueño, PR 11): lo que crea un cuadre no apaga el aviso.
  if (txn.type === 'adjustment' || txn.cuadre) return false;
  return txn.fixedMonthlyId === null || txn.fixedLinkedByOwner === true;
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

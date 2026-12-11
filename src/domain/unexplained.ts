// Lo "sin explicar" (CLAUDE.md §16.1; Etapa 2, PR 10, D7). Funciones puras.
//
// POR QUÉ: un cuadre con motivo "No sé" corrige el saldo, pero la plata se fue (o llegó) sin que se sepa
// a qué. Mostrar cuánto quedó así en el mes invita a revisarlo antes de que se vuelva costumbre.
//
// Reglas (D7):
//   - Solo cuentan los ajustes que un cuadre marcó 'unknown'. Los ajustes viejos (antes del PR 10) no
//     traen motivo y no cuentan: el corte (D10) ya los dejó atrás.
//   - Faltantes y sobrantes se SUMAN, no se compensan: $50.000 que faltan y $50.000 que sobran son
//     $100.000 sin explicar, no cero.
//   - El monto es el de pesos (`amount`), también en un cuadre en divisa (su conversión del día).
import type { TransactionDraft } from './types';
import type { UnexplainedSummary } from './UnexplainedSummary';

export type { UnexplainedSummary } from './UnexplainedSummary';

/** ¿Este movimiento es un cuadre "sin explicar"? */
export function isUnexplained(txn: Pick<TransactionDraft, 'type' | 'cuadre'>): boolean {
  return txn.type === 'adjustment' && txn.cuadre === 'unknown';
}

/**
 * Los cuadres sin explicar del mes y su total. El mes de cada movimiento llega como función para no
 * acoplar el dominio a `Timestamp` (la UI pasa `(t) => monthKey(t.date)`: cuenta el día del cuadre).
 */
export function unexplainedInMonth<T extends TransactionDraft>(
  transactions: T[],
  month: string,
  monthOf: (txn: T) => string,
): UnexplainedSummary<T> {
  const entries = transactions.filter((t) => isUnexplained(t) && monthOf(t) === month);
  return { total: entries.reduce((sum, t) => sum + t.amount, 0), entries };
}

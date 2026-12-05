// Codificación de un EntityRef como string para usarlo en <select> y viceversa.
import type { EntityRef, LedgerEntityKind } from '../domain/types';

export const refToValue = (ref: EntityRef | null): string => (ref ? `${ref.kind}:${ref.id}` : '');

export function valueToRef(value: string): EntityRef | null {
  if (!value) return null;
  const [kind, id] = value.split(':');
  return { kind: kind as LedgerEntityKind, id: id ?? '' };
}

/**
 * Nombre de la cuenta, tarjeta o crédito al que apunta un EntityRef ('—' si no hay o ya no existe).
 * Arma el índice una sola vez para resolver muchos movimientos (listas del Registro y de Anotar).
 */
export function buildEntityNameLookup(entities: {
  accounts: Array<{ id: string; name: string }>;
  cards: Array<{ id: string; name: string }>;
  loans: Array<{ id: string; name: string }>;
}): (ref: EntityRef | null) => string {
  const names = new Map<string, string>();
  entities.accounts.forEach((a) => names.set(refToValue({ kind: 'account', id: a.id }), a.name));
  entities.cards.forEach((c) => names.set(refToValue({ kind: 'card', id: c.id }), c.name));
  entities.loans.forEach((l) => names.set(refToValue({ kind: 'loan', id: l.id }), l.name));
  return (ref) => (ref ? (names.get(refToValue(ref)) ?? '—') : '—');
}

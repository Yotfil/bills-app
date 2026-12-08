import type { EntityRef } from './types';

// Un valor de saldo tal como se guarda: un número, null (ausente) o un mapa moneda → monto
// (`CreditCard.foreignDebts`).
export type LedgerValue = number | null | Record<string, number>;

// Los campos de saldo de una entidad (cachés y semillas), por nombre de campo.
export type LedgerState = Record<string, LedgerValue>;

// Lo que Recalcular escribe en una entidad (Etapa 2, PR 6). `before` es el estado de saldos que se leyó
// para la vista previa: al aplicar se compara con el del servidor (si cambió, no se escribe nada) y se
// guarda como respaldo.
export interface LedgerPatch {
  entity: EntityRef;
  fields: LedgerState;
  before: LedgerState;
}

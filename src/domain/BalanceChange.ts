import type { EntityRef } from './types';

// Qué número de la entidad cambia: el saldo (cuenta o crédito), la deuda (tarjeta) o el saldo en pesos
// que una cuenta en divisa guarda solo como referencia sin conexión (§5.1).
export type BalanceMeasure = 'balance' | 'debt' | 'cop_reference';

// Un saldo que Recalcular corregiría (Etapa 2, PR 6): lo que dice la caché hoy contra lo que dicen los
// movimientos. Es lo que ve el dueño en la vista previa antes de que se escriba nada.
export interface BalanceChange {
  entity: EntityRef;
  name: string;
  measure: BalanceMeasure;
  currency: string | null; // null = pesos; 'USD' = el monto en esa divisa
  current: number;
  correct: number;
}

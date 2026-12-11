import type { Timestamp } from 'firebase/firestore';
import type { CuadreReason, EntityRef } from './types';

// Lo que necesita `buildCuadreMovement` (D5): qué se cuadra, contra qué y por qué.
export interface BuildCuadreInput {
  entity: EntityRef;
  // El valor que dice la app (la caché, D15) y el que dice el banco. En pesos, o en la divisa si se
  // cuadra en una divisa (`foreign`).
  registered: number;
  real: number;
  reason: CuadreReason;
  date: Timestamp;
  // Ids de las categorías de sistema: "Ajuste / Reconciliación" (para "No sé") y "Costos del banco".
  categories: { adjustment: string; bankCosts: string };
  // Categoría del gasto no anotado (la elige el dueño; "Otros" por defecto en la hoja). Solo para
  // 'unrecorded_expense'.
  expenseCategoryId?: string | null;
  note?: string | null;
  // Cuadre en divisa: la moneda y la tasa del día para el monto en pesos. Ausente = en pesos.
  foreign?: { currency: string; rateToCop: number } | null;
}

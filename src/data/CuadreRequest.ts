import type { CuadreReason, EntityRef } from '../domain/types';

// Lo que pide la hoja de Cuadrar al confirmar (Etapa 2, PR 11).
export interface CuadreRequest {
  entity: EntityRef;
  // Moneda del cuadre: null = pesos; 'USD' para una cuenta en dólares o la deuda en dólares de una tarjeta.
  currency: string | null;
  // El valor que la hoja le mostró al dueño como "la app dice". Si al confirmar la entidad ya dice otra
  // cosa (otro dispositivo, un movimiento nuevo), no se cuadra: la diferencia mostrada ya no es la real.
  shownRegistered: number;
  real: number;
  // Motivo de la diferencia. null solo si no hay diferencia ("Cuadra perfecto").
  reason: CuadreReason | null;
  // Tasa del día de `currency` (pesos por unidad). Obligatoria si se cuadra en divisa.
  rateToCop: number | null;
  // Ids de las categorías de sistema (la hoja ya las tiene). null = aún no existe en este dispositivo.
  categories: { adjustment: string | null; bankCosts: string | null };
  expenseCategoryId?: string | null; // para 'unrecorded_expense'
  note?: string | null;
}

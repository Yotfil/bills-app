// Qué tipo de salida de plata es cada movimiento (Etapa 3, T7 y D19). Lógica PURA.
//
// - VARIABLE: un gasto que no paga un fijo (anotado a mano, o un "gasto que no anoté" de Cuadrar). Es lo
//   único que consume un presupuesto (D19) y lo que Gastos muestra por defecto.
// - FIJO: un gasto con `fixedMonthlyId`: lo creó la app al pagar un fijo, o el dueño lo enlazó con "Ya lo
//   anoté" (`fixedLinkedByOwner`): para "en qué gasto" es el pago de un fijo.
//   Excepción: el pago de un fijo que la migración pasó a presupuesto (`budgetMigrated`, D23) cuenta como
//   variable, para que la historia de Mercado y compañía no quede vacía en las tendencias.
// - DEUDA: un abono a tarjeta o crédito. No es gasto (§5.4), pero es plata que salió.
// - COSTOS DEL BANCO: gastos en esa categoría de sistema (D6). Gastos los suma solo con el interruptor.
// Ingresos, transferencias y ajustes no son salidas de gasto: no se clasifican.
//
// Los montos de un abono a crédito se reparten en el PR 11 (capital como deuda, `financeCost` como costo
// del banco, D13); aquí solo se decide el tipo de cada movimiento.
import { isReportedSpend, type SpendExclusions } from './reports';
import type { TransactionDraft } from './types';

export type SpendKind = 'variable' | 'fixed' | 'debt' | 'bank_cost';

// `budgetMigrated` aún no está en `Transaction`: lo escribe la migración (PR 7). Se lee como opcional.
export type ClassifiableTxn = TransactionDraft & { budgetMigrated?: boolean };

/** ¿Es gasto variable? Un gasto reportable que no paga un fijo (o cuyo fijo pasó a presupuesto). */
export function isVariableSpend(txn: ClassifiableTxn, excluded: SpendExclusions): boolean {
  if (!isReportedSpend(txn, excluded)) return false;
  return txn.fixedMonthlyId === null || txn.budgetMigrated === true;
}

/**
 * El tipo de salida de un movimiento, o null si no es una salida de gasto (ingreso, transferencia,
 * ajuste, o un gasto en otra categoría fuera de los reportes). `bankCostCategoryIds` son las categorías
 * "Costos del banco" (`bankCostsCategoryIds`); también están en `excluded`, por eso se miran primero.
 */
export function spendKind(
  txn: ClassifiableTxn,
  context: { excluded: SpendExclusions; bankCostCategoryIds: ReadonlySet<string> },
): SpendKind | null {
  if (txn.type === 'debt_payment') return 'debt';
  if (txn.type !== 'expense') return null;
  if (txn.categoryId !== null && context.bankCostCategoryIds.has(txn.categoryId))
    return 'bank_cost';
  if (!isReportedSpend(txn, context.excluded)) return null;
  return isVariableSpend(txn, context.excluded) ? 'variable' : 'fixed';
}

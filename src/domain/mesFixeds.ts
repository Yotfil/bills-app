// Fijos de un mes sin el estado "Destinado" (Etapa 3, D16 y D21). Lógica PURA.
//
// Un fijo está PAGADO o SIN PAGAR. "Este mes no aplica" (D12) lo saca de la cuenta sin tocar su estado.
// Un documento viejo en 'allocated' (destinado) llega como pendiente: lo traduce el converter (T1).
import { daysInMonthKey } from './autoPay';
import type { FixedObligationMonthly } from './types';
import type { MesFixedGroups } from './MesFixedGroups';
import type { MesTotals } from './MesTotals';
import type { MonthUnpaidCount } from './MonthUnpaidCount';

export type { MesFixedGroups } from './MesFixedGroups';
export type { MesTotals } from './MesTotals';
export type { MonthUnpaidCount } from './MonthUnpaidCount';

type UnpaidCheck = Pick<FixedObligationMonthly, 'status' | 'notApplicable'>;

/** ¿El fijo sigue sin pagar y aplica este mes? Pendiente, sin "no aplica". */
export function isUnpaidFixed(fixed: UnpaidCheck): boolean {
  return fixed.status !== 'paid' && !fixed.notApplicable;
}

/**
 * Totales de los fijos de UN mes: cuántos pagados, cuántos sin pagar y cuánto falta por salir. Un pagado
 * cuenta como pagado aunque conserve la marca "no aplica" (pagarlo la apaga en la base, D12).
 */
export function mesTotals(monthFixeds: FixedObligationMonthly[]): MesTotals {
  const totals: MesTotals = {
    paidAmount: 0,
    unpaidAmount: 0,
    counts: { paid: 0, unpaid: 0, notApplicable: 0, total: 0 },
  };
  for (const fixed of monthFixeds) {
    if (fixed.status === 'paid') {
      totals.paidAmount += fixed.paidAmount ?? fixed.budgetedAmount;
      totals.counts.paid += 1;
    } else if (fixed.notApplicable) {
      totals.counts.notApplicable += 1;
    } else {
      totals.unpaidAmount += fixed.budgetedAmount;
      totals.counts.unpaid += 1;
    }
  }
  totals.counts.total = totals.counts.paid + totals.counts.unpaid;
  return totals;
}

/**
 * Los fijos de meses ANTERIORES a `month` que quedaron sin pagar, para el aviso de Mes ("Te quedó 1 fijo
 * sin pagar de noviembre", D16). No descuentan del disponible: el aviso pide pagarlos, enlazarlos o
 * marcarlos "no aplica". Un fijo en $0 no entra: no hay nada que pagar en él (ni se puede pagar: el monto
 * de un movimiento es mayor que 0, §3). Ordenados del mes más viejo al más nuevo y, dentro del mes, por
 * nombre.
 */
export function unpaidFromPastMonths(
  fixeds: FixedObligationMonthly[],
  month: string,
): FixedObligationMonthly[] {
  // Los meses 'YYYY-MM' se comparan bien como texto.
  return fixeds
    .filter((f) => f.month < month && isUnpaidFixed(f) && f.budgetedAmount > 0)
    .sort((a, b) => a.month.localeCompare(b.month) || a.name.localeCompare(b.name, 'es'));
}

/**
 * ¿El fijo está configurado para cobrarse solo? Lo dice su día de cobro automático (§5.3). Con
 * `fixedDay`, es lo único que lee ese campo para agrupar, ordenar y mostrar (T11): el PR 6 suma aquí el
 * día de los que paga el dueño.
 */
export function isAutoPay(fixed: Pick<FixedObligationMonthly, 'autoPayDay'>): boolean {
  return fixed.autoPayDay != null;
}

/**
 * El día del mes del fijo, o null si no tiene. Hoy solo lo tiene el que se cobra solo (T11). En un mes
 * corto es el último día del mes (un fijo del 31 es del 28 en febrero), igual que lo fecha el auto-pago.
 */
export function fixedDay(
  fixed: Pick<FixedObligationMonthly, 'autoPayDay' | 'month'>,
): number | null {
  if (fixed.autoPayDay == null) return null;
  return Math.min(fixed.autoPayDay, daysInMonthKey(fixed.month));
}

/**
 * ¿El auto-pago todavía va a cobrar este fijo? Sin pagar, con día de cobro, y además:
 * - no se auto-pagó ya este mes: `autoPaidAt` sobrevive a "Deshacer pago" para que el cobro no se repita
 *   (§5.3), así que un pago deshecho lo tiene que hacer el dueño;
 * - no es de un mes pasado: el auto-pago solo mira el mes en curso.
 * Un fijo que el auto-pago salta (monto $0, medio archivado…) sigue contando: se reintenta en cada
 * apertura y el aviso lo nombra.
 */
export function willAutoPay(
  fixed: Pick<
    FixedObligationMonthly,
    'status' | 'notApplicable' | 'autoPayDay' | 'autoPaidAt' | 'month'
  >,
  currentMonth: string,
): boolean {
  return (
    isUnpaidFixed(fixed) && isAutoPay(fixed) && !fixed.autoPaidAt && fixed.month >= currentMonth
  );
}

/** Orden de las listas de Mes: por día (un fijo sin día va después de los que tienen) y luego por nombre. */
export function compareByDayThenName(
  a: FixedObligationMonthly,
  b: FixedObligationMonthly,
  dayOf: (fixed: FixedObligationMonthly) => number | null = fixedDay,
): number {
  const dayA = dayOf(a);
  const dayB = dayOf(b);
  if (dayA !== dayB) {
    if (dayA === null) return 1;
    if (dayB === null) return -1;
    return dayA - dayB;
  }
  return a.name.localeCompare(b.name, 'es');
}

/**
 * Los fijos de UN mes repartidos como los muestra Mes (D21): los que paga el dueño, los que se cobran
 * solos, los que no aplican este mes y los pagados. Cada grupo va ordenado por día y nombre. Un pagado es
 * pagado aunque conserve la marca "no aplica" (como en `mesTotals`). "Se cobran solos" son solo los que
 * el auto-pago todavía va a cobrar (`willAutoPay`): uno con día de cobro que ya no se cobrará solo (pago
 * deshecho, mes pasado) queda con los que paga el dueño, para que no se quede esperando un cobro que no
 * llega.
 */
export function groupMesFixeds(
  monthFixeds: FixedObligationMonthly[],
  currentMonth: string,
): MesFixedGroups {
  const groups: MesFixedGroups = { manual: [], auto: [], notApplicable: [], paid: [] };
  for (const fixed of monthFixeds) {
    if (fixed.status === 'paid') groups.paid.push(fixed);
    else if (fixed.notApplicable) groups.notApplicable.push(fixed);
    else if (willAutoPay(fixed, currentMonth)) groups.auto.push(fixed);
    else groups.manual.push(fixed);
  }
  const byDayThenName = (a: FixedObligationMonthly, b: FixedObligationMonthly) =>
    compareByDayThenName(a, b);
  groups.manual.sort(byDayThenName);
  groups.auto.sort(byDayThenName);
  groups.notApplicable.sort(byDayThenName);
  groups.paid.sort(byDayThenName);
  return groups;
}

/**
 * Cuántos fijos hay por mes, del mes más reciente al más viejo. No filtra: cuenta la lista que recibe.
 * Con `unpaidFromPastMonths` arma el aviso de Mes: un botón por cada mes pasado que quedó con fijos sin
 * pagar (D16).
 */
export function countByMonth(fixeds: FixedObligationMonthly[]): MonthUnpaidCount[] {
  const counts = new Map<string, number>();
  for (const fixed of fixeds) counts.set(fixed.month, (counts.get(fixed.month) ?? 0) + 1);
  return [...counts.entries()]
    .map(([month, count]) => ({ month, count }))
    .sort((a, b) => b.month.localeCompare(a.month));
}

/** Suma del monto presupuestado de una lista de fijos (el total de un grupo de Mes). */
export function budgetedTotal(fixeds: Pick<FixedObligationMonthly, 'budgetedAmount'>[]): number {
  return fixeds.reduce((sum, f) => sum + f.budgetedAmount, 0);
}

/**
 * El monto que se muestra de un fijo: si está pagado, lo que de verdad se pagó (§5.3: puede diferir de lo
 * presupuestado); si no, lo presupuestado.
 */
export function fixedShownAmount(
  fixed: Pick<FixedObligationMonthly, 'status' | 'paidAmount' | 'budgetedAmount'>,
): number {
  return fixed.status === 'paid'
    ? (fixed.paidAmount ?? fixed.budgetedAmount)
    : fixed.budgetedAmount;
}

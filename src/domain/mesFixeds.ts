// Fijos de un mes sin el estado "Destinado" (Etapa 3, D16 y D21). Lógica PURA.
//
// Un fijo está PAGADO o SIN PAGAR. "Este mes no aplica" (D12) lo saca de la cuenta sin tocar su estado.
// Un documento viejo en 'allocated' (destinado) llega como pendiente: lo traduce el converter (T1).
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
 * marcarlos "no aplica". Ordenados del mes más viejo al más nuevo y, dentro del mes, por nombre.
 */
export function unpaidFromPastMonths(
  fixeds: FixedObligationMonthly[],
  month: string,
): FixedObligationMonthly[] {
  // Los meses 'YYYY-MM' se comparan bien como texto.
  return fixeds
    .filter((f) => f.month < month && isUnpaidFixed(f))
    .sort((a, b) => a.month.localeCompare(b.month) || a.name.localeCompare(b.name, 'es'));
}

/**
 * ¿El fijo se cobra solo? Hoy lo dice su día de cobro automático (§5.3). Con `fixedDay`, es lo único que
 * lee ese campo para agrupar, ordenar y mostrar (T11): el PR 6 suma aquí el día de los que paga el dueño.
 */
export function isAutoPay(fixed: Pick<FixedObligationMonthly, 'autoPayDay'>): boolean {
  return fixed.autoPayDay != null;
}

/** El día del mes del fijo, o null si no tiene. Hoy solo lo tiene el que se cobra solo (T11). */
export function fixedDay(fixed: Pick<FixedObligationMonthly, 'autoPayDay'>): number | null {
  return fixed.autoPayDay ?? null;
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
 * pagado aunque conserve la marca "no aplica" (como en `mesTotals`).
 */
export function groupMesFixeds(monthFixeds: FixedObligationMonthly[]): MesFixedGroups {
  const groups: MesFixedGroups = { manual: [], auto: [], notApplicable: [], paid: [] };
  for (const fixed of monthFixeds) {
    if (fixed.status === 'paid') groups.paid.push(fixed);
    else if (fixed.notApplicable) groups.notApplicable.push(fixed);
    else if (isAutoPay(fixed)) groups.auto.push(fixed);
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
 * Cuántos fijos hay por mes, del mes más reciente al más viejo. Con `unpaidFromPastMonths` arma el aviso
 * de Mes: un botón por cada mes pasado que quedó con fijos sin pagar (D16).
 */
export function unpaidCountByMonth(fixeds: FixedObligationMonthly[]): MonthUnpaidCount[] {
  const counts = new Map<string, number>();
  for (const fixed of fixeds) counts.set(fixed.month, (counts.get(fixed.month) ?? 0) + 1);
  return [...counts.entries()]
    .map(([month, count]) => ({ month, count }))
    .sort((a, b) => b.month.localeCompare(a.month));
}

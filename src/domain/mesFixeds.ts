// Fijos de un mes sin el estado "Destinado" (Etapa 3, D16 y D21). Lógica PURA.
//
// Un fijo está PAGADO o SIN PAGAR. "Este mes no aplica" (D12) lo saca de la cuenta sin tocar su estado.
// Un documento viejo en 'allocated' (destinado) cuenta como sin pagar: el dinero aún no salió (T1).
import type { FixedObligationMonthly } from './types';
import type { MesTotals } from './MesTotals';

export type { MesTotals } from './MesTotals';

type UnpaidCheck = Pick<FixedObligationMonthly, 'status' | 'notApplicable'>;

/** ¿El fijo sigue sin pagar y aplica este mes? Pendiente o destinado viejo, sin "no aplica". */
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

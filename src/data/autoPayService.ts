// Auto-registro de gastos fijos en su día de cobro (§5.3). Recorre los fijos del mes en curso y, para
// los que toca hoy (`isAutoPayDue`), crea el movimiento con su monto/medio configurados con
// `autoPayFixed`: una transacción que relee el fijo, así otro dispositivo no lo paga dos veces (Etapa 2,
// PR 3), y que en un solo commit baja el saldo, lo marca pagado y setea el guard `autoPaidAt`. Para
// abonos a deuda, resuelve el destino (tarjeta/crédito) por `debtTargetId`. Lo dispara el watcher.
import { autoPayFixed } from './fixedMonthlyRepository';
import { autoPaySkipReason, isAutoPayDue, type AutoPayContext } from '../domain/autoPay';
import type { EntityRef, FixedObligationMonthly } from '../domain/types';
import type { AutoPayResult } from './AutoPayResult';

export type { AutoPayResult } from './AutoPayResult';

/**
 * Auto-registra los fijos que toca hoy.
 * - Uno que no se puede pagar solo (monto $0, medio archivado o en otra moneda, deuda destino
 *   archivada) se SALTA y se devuelve con su motivo para avisarle al dueño (D9), sin detener a los
 *   demás.
 * - Uno que falla al escribir (p.ej. sin conexión) se devuelve en `failedIds` para reintentarlo, y
 *   tampoco detiene a los demás. Antes, el primer error cortaba el ciclo en cada apertura de la app.
 */
export async function autoPayDueFixeds(
  uid: string,
  fijos: FixedObligationMonthly[],
  todayDay: number,
  context: AutoPayContext,
  daysInMonth = 31,
): Promise<AutoPayResult> {
  const result: AutoPayResult = { paid: 0, failedIds: [], skipped: [] };
  for (const f of fijos) {
    if (!isAutoPayDue(f, todayDay, daysInMonth)) continue;

    const reason = autoPaySkipReason(f, context);
    if (reason) {
      result.skipped.push({ fixedId: f.id, name: f.name, reason });
      continue;
    }

    // `autoPaySkipReason` ya comprobó que la deuda destino de un abono existe y está activa.
    let debtTarget: EntityRef | null = null;
    if (f.payKind === 'debt_payment') {
      const isCard = context.cards.some((c) => c.id === f.debtTargetId);
      debtTarget = { kind: isCard ? 'card' : 'loan', id: f.debtTargetId ?? '' };
    }

    try {
      // false = otro dispositivo o pestaña ya lo pagó: no hay nada que contar aquí.
      if (await autoPayFixed(uid, f.id, debtTarget)) result.paid += 1;
    } catch {
      result.failedIds.push(f.id);
    }
  }
  return result;
}

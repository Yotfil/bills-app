// Auto-registro de gastos fijos en su día de cobro (§5.3). Recorre los fijos del mes en curso y, para
// los que toca hoy según la copia del dispositivo (`isAutoPayDue`), llama a `autoPayFixed`: una
// transacción que relee el fijo del servidor y decide con esa copia (Etapa 2, PR 3) si aún toca, si se
// puede pagar solo y con qué; en un solo commit baja el saldo, lo marca pagado y setea `autoPaidAt`.
// Lo dispara el watcher al abrir la app.
import { autoPayFixed } from './fixedMonthlyRepository';
import { isAutoPayDue, type AutoPayContext } from '../domain/autoPay';
import type { FixedObligationMonthly } from '../domain/types';
import type { AutoPayResult } from './AutoPayResult';

export type { AutoPayResult } from './AutoPayResult';

/**
 * Auto-registra los fijos que toca hoy.
 * - Uno que no se puede pagar solo (monto $0, medio archivado, inexistente o en otra moneda, abono
 *   desde una tarjeta, deuda destino archivada) se SALTA y se devuelve con su motivo para avisarle al
 *   dueño (D9), sin detener a los demás.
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
    try {
      const outcome = await autoPayFixed(uid, f.id, { todayDay, daysInMonth, context });
      if (outcome === 'paid') result.paid += 1;
      // 'not_due': otro dispositivo ya lo pagó o lo cambió; no hay nada que contar ni avisar.
      else if (outcome !== 'not_due') {
        result.skipped.push({ fixedId: f.id, name: f.name, reason: outcome });
      }
    } catch {
      result.failedIds.push(f.id);
    }
  }
  return result;
}

// Auto-registro de gastos fijos en su día de cobro (§5.3). Recorre los fijos del mes en curso y, para
// los que toca hoy (`isAutoPayDue`), crea el movimiento con su monto/medio configurados con
// `autoPayFixed`: una transacción que relee el fijo, así otro dispositivo no lo paga dos veces (Etapa 2,
// PR 3), y que en un solo commit baja el saldo, lo marca pagado y setea el guard `autoPaidAt`. Para
// abonos a deuda, resuelve el destino (tarjeta/crédito) por `debtTargetId`. Lo dispara el watcher.
import { autoPayFixed } from './fixedMonthlyRepository';
import { isAutoPayDue } from '../domain/autoPay';
import type { CreditCard, EntityRef, FixedObligationMonthly, Loan } from '../domain/types';
import type { AutoPayResult } from './AutoPayResult';

export type { AutoPayResult } from './AutoPayResult';

/**
 * Auto-registra los fijos que toca hoy. Un fijo que falla (p.ej. monto 0, que la validación rechaza)
 * NO detiene a los demás: se cuenta en `failed` y se sigue con el siguiente. Antes, el primer error
 * cortaba el ciclo y los siguientes no se pagaban nunca, en cada apertura de la app.
 */
export async function autoPayDueFixeds(
  uid: string,
  fijos: FixedObligationMonthly[],
  todayDay: number,
  cards: CreditCard[],
  loans: Loan[],
  daysInMonth = 31,
): Promise<AutoPayResult> {
  const result: AutoPayResult = { paid: 0, failed: 0 };
  for (const f of fijos) {
    if (!isAutoPayDue(f, todayDay, daysInMonth)) continue;

    let debtTarget: EntityRef | null = null;
    if (f.payKind === 'debt_payment') {
      const card = cards.find((c) => c.id === f.debtTargetId);
      const loan = loans.find((l) => l.id === f.debtTargetId);
      debtTarget = card
        ? { kind: 'card', id: card.id }
        : loan
          ? { kind: 'loan', id: loan.id }
          : null;
      if (!debtTarget) continue; // sin destino válido no se puede auto-pagar el abono
    }

    try {
      // false = otro dispositivo o pestaña ya lo pagó: no hay nada que contar aquí.
      if (await autoPayFixed(uid, f.id, debtTarget)) result.paid += 1;
    } catch {
      result.failed += 1;
    }
  }
  return result;
}

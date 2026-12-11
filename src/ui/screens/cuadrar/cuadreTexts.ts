// Textos de la hoja de Cuadrar (Etapa 2, PR 11): los de la maqueta para cuentas y, para tarjetas y
// créditos (D5, D8), los equivalentes en "debes". Viven aparte para que el componente solo pinte.
import { formatCop, formatForeignAmount } from '../../../lib/currency';
import type { AdjustmentDirection, CuadreReason, LedgerEntityKind } from '../../../domain/types';

/** Cómo se lee cada motivo según lo que se cuadra. */
export function cuadreReasonLabel(kind: LedgerEntityKind, reason: CuadreReason): string {
  switch (reason) {
    case 'unrecorded_expense':
      return kind === 'card' ? 'Una compra que no anoté' : 'Un gasto que no anoté';
    case 'bank_cost':
      if (kind === 'account') return 'Comisión, 4x1000 o cuota de manejo';
      if (kind === 'card') return 'Intereses, seguro o cuota de manejo';
      return 'Intereses y seguros';
    case 'income':
      return 'Un ingreso o rendimiento';
    case 'card_refund':
      return 'Una devolución o cashback';
    case 'unknown':
      return 'No sé';
  }
}

/** Un monto en la moneda del cuadre: pesos, o "12,50 USD". */
export function cuadreAmount(value: number, currency: string | null): string {
  return currency ? `${formatForeignAmount(value)} ${currency}` : formatCop(value);
}

/** "La app dice…": el valor que sigue la app, como pregunta para el dueño. */
export function cuadrePrompt(kind: LedgerEntityKind, registered: string): string {
  return kind === 'account'
    ? `La app dice ${registered}. ¿Cuánto hay de verdad?`
    : `La app dice que debes ${registered}. ¿Cuánto debes de verdad?`;
}

/** "Faltan $X" / "Sobran $X" en una cuenta; "Debes $X más/menos" en una tarjeta o un crédito. */
export function cuadreDifference(
  kind: LedgerEntityKind,
  direction: AdjustmentDirection,
  amount: string,
): string {
  if (kind === 'account') return direction === 'decrease' ? `Faltan ${amount}` : `Sobran ${amount}`;
  return direction === 'increase' ? `Debes ${amount} más` : `Debes ${amount} menos`;
}

/** ¿La diferencia es plata que se fue (faltante en una cuenta, más deuda)? Se pinta como aviso. */
export function isCuadreLoss(kind: LedgerEntityKind, direction: AdjustmentDirection): boolean {
  return kind === 'account' ? direction === 'decrease' : direction === 'increase';
}

/** "Cuadrada hoy / ayer / hace N días", o "Sin cuadrar todavía". Un crédito es masculino. */
export function cuadradaLabel(days: number | null, kind: LedgerEntityKind): string {
  const word = kind === 'loan' ? 'Cuadrado' : 'Cuadrada';
  if (days === null) return 'Sin cuadrar todavía';
  if (days === 0) return `${word} hoy`;
  if (days === 1) return `${word} ayer`;
  return `${word} hace ${days} días`;
}

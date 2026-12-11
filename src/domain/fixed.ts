// Obligaciones fijas: máquina de estados y conexión fijo→registro (CLAUDE.md §5.2, §5.3).
// Lógica pura: decide transiciones válidas y construye la transacción que se crea al pagar.
// Los timestamps (paidAt, date) los pone la capa de datos; aquí se reciben. Los totales del mes
// viven en `mesFixeds.ts`.
import type { FixedObligationMonthly, FixedStatus, TransactionDraft } from './types';
import type { PayFixedOptions } from './PayFixedOptions';
import type { FixedCleanup } from './FixedCleanup';

export type { PayFixedOptions } from './PayFixedOptions';
export type { FixedCleanup } from './FixedCleanup';

/**
 * Suma del aporte a "Falta por salir" de los gastos "apagados" (§8.3): Σ `amountOf` de los items
 * apagados que están PENDIENTES (los únicos que cuentan en lo que falta). Apagar un pagado no suma (su
 * aporte es 0). Es un cálculo de visualización temporal; no toca saldos.
 */
export function mutedPendingTotal(
  monthlyFixeds: FixedObligationMonthly[],
  isMuted: (id: string) => boolean,
  statusOf: (fixed: FixedObligationMonthly) => FixedStatus = (f) => f.status,
  amountOf: (fixed: FixedObligationMonthly) => number = (f) => f.paidAmount ?? f.budgetedAmount,
): number {
  return monthlyFixeds.reduce(
    (sum, f) =>
      isMuted(f.id) && !f.notApplicable && statusOf(f) === 'pending' ? sum + amountOf(f) : sum,
    0,
  );
}

// Transiciones permitidas (§5.2): pendiente→pagado. Sin "Destinado" (Etapa 3) no hay paso intermedio.
// No se permite "deshacer" hacia atrás desde aquí (deshacer un pago es borrar o desenlazar su
// movimiento, `revertFixedPayment`).
const ALLOWED_TRANSITIONS: Record<FixedStatus, FixedStatus[]> = {
  pending: ['paid'],
  paid: [],
};

export function canTransition(from: FixedStatus, to: FixedStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/**
 * Reparte los fijos de una limpieza ("Eliminar" por selección, "Vaciar mes") entre los que se
 * pueden quitar y los PAGADOS, que se conservan (D11). Un pago se deshace desde el pago ("Deshacer
 * pago"), no desde una limpieza: quitar un pagado borraría también su movimiento y devolvería la
 * plata. Un "pagado sin movimiento" también se conserva (es un registro de que ya se pagó).
 */
export function splitForCleanup(fijos: FixedObligationMonthly[]): FixedCleanup {
  return {
    removable: fijos.filter((f) => f.status !== 'paid'),
    keptPaid: fijos.filter((f) => f.status === 'paid'),
  };
}

/**
 * Construye la transacción que se crea automáticamente al marcar un fijo como pagado
 * (§5.3). Si el fijo es un abono a deuda, genera un movimiento `debt_payment`; si no, un
 * `expense`. Devuelve un borrador (sin id/timestamps de auditoría), listo para validar y
 * persistir.
 */
export function buildTransactionFromFixed(
  fixed: FixedObligationMonthly,
  options: PayFixedOptions,
): TransactionDraft {
  const base = {
    date: options.date,
    concept: fixed.name,
    amount: options.amount,
    tags: [] as string[],
    note: null,
    fixedMonthlyId: fixed.id,
    // El movimiento se fecha cuando se paga (options.date = hoy), pero pertenece al MES del fijo para
    // los presupuestos: pagar por adelantado un fijo de otro mes consume el presupuesto de ESE mes.
    periodMonth: fixed.month,
  };

  if (fixed.payKind === 'debt_payment') {
    // La cuota de un CRÉDITO lleva sus intereses y seguro (D1): el crédito baja solo el capital. Sin
    // ellos (o si la deuda es una tarjeta) el campo no va y todo el abono es capital.
    const financeCost =
      options.debtTarget?.kind === 'loan' && options.financeCost ? options.financeCost : null;
    return {
      ...base,
      type: 'debt_payment',
      categoryId: null, // los abonos no cuentan como gasto (§5.4)
      source: options.paymentMethod,
      destination: options.debtTarget ?? null,
      adjustmentDirection: null,
      ...(financeCost ? { financeCost } : {}),
    };
  }

  return {
    ...base,
    type: 'expense',
    categoryId: fixed.categoryId,
    source: options.paymentMethod,
    destination: null,
    adjustmentDirection: null,
  };
}

/**
 * ¿Un movimiento editado sigue siendo el pago de este fijo? Lo es mientras conserve el tipo que el fijo
 * genera (gasto, o abono a LA deuda del fijo). Si el dueño lo convierte en otra cosa (una transferencia,
 * un ingreso, un abono a otra deuda), ya no lo paga: quien guarda la edición devuelve el fijo a
 * pendiente y suelta el enlace, en vez de dejarlo "pagado" con un movimiento que ya no es su pago.
 */
export function stillPaysFixed(
  fixed: Pick<FixedObligationMonthly, 'payKind' | 'debtTargetId'>,
  txn: Pick<TransactionDraft, 'type' | 'destination'>,
): boolean {
  if (fixed.payKind !== 'debt_payment') return txn.type === 'expense';
  if (txn.type !== 'debt_payment') return false;
  return !fixed.debtTargetId || txn.destination?.id === fixed.debtTargetId;
}

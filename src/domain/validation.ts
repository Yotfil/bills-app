// Validación de transacciones (CLAUDE.md §11). Reglas puras y testeables: una transacción
// inválida NO se debe poder guardar. `validateTransaction` devuelve la lista de errores
// (vacía = válida); `assertValidTransaction` lanza si hay alguno.
import { isCardRefund } from './cardRefund';
import { isLoanPayment } from './loanCost';
import type { TransactionDraft } from './types';

export type ValidationError =
  | 'amount_must_be_positive_integer'
  | 'expense_requires_account_or_card_source'
  | 'expense_requires_category'
  | 'expense_forbids_destination'
  | 'expense_forbids_adjustment_direction'
  // El nombre es anterior a las devoluciones (hoy también vale una tarjeta). Se conserva porque el
  // código viaja al registro de uso y debe poder compararse con la línea base (§5.12).
  | 'income_requires_account_destination'
  | 'income_forbids_source'
  | 'transfer_requires_account_source'
  | 'transfer_requires_distinct_account_destination'
  | 'debt_payment_requires_account_source'
  | 'debt_payment_requires_card_or_loan_destination'
  | 'adjustment_requires_source'
  | 'adjustment_requires_category'
  | 'adjustment_requires_direction'
  | 'budget_boosts_only_on_income'
  | 'budget_boosts_forbidden_on_card_refund'
  | 'budget_boost_invalid'
  | 'foreign_amount_must_be_positive'
  | 'foreign_requires_currency'
  | 'foreign_forbidden_on_debt_payment'
  | 'foreign_requires_account_side'
  | 'destination_amount_only_on_transfer'
  | 'destination_amount_must_be_positive'
  | 'destination_foreign_amount_must_be_positive'
  | 'destination_foreign_requires_currency'
  | 'foreign_debt_payment_requires_card'
  | 'finance_cost_must_be_non_negative_integer'
  | 'finance_cost_exceeds_amount'
  | 'finance_cost_only_on_loan_payment'
  | 'expense_from_loan_requires_bank_cost'
  | 'cuadre_reason_mismatch';

/** El monto se guarda como entero de pesos, SIEMPRE positivo (CLAUDE.md §3, §11). */
function isPositiveIntegerAmount(amount: number): boolean {
  return Number.isInteger(amount) && amount > 0;
}

export function validateTransaction(txn: TransactionDraft): ValidationError[] {
  const errors: ValidationError[] = [];

  // Regla común a todos los tipos.
  if (!isPositiveIntegerAmount(txn.amount)) {
    errors.push('amount_must_be_positive_integer');
  }

  switch (txn.type) {
    case 'expense': {
      // Un gasto sale de una cuenta o de una tarjeta. De un CRÉDITO solo sale un costo del banco que
      // atrapó un cuadre (intereses o seguros, D5): un gasto suelto no sube la deuda de un crédito.
      if (txn.source?.kind === 'loan') {
        if (txn.cuadre !== 'bank_cost') errors.push('expense_from_loan_requires_bank_cost');
      } else if (txn.source?.kind !== 'account' && txn.source?.kind !== 'card') {
        errors.push('expense_requires_account_or_card_source');
      }
      if (!txn.categoryId) {
        errors.push('expense_requires_category');
      }
      if (txn.destination !== null) {
        errors.push('expense_forbids_destination');
      }
      if (txn.adjustmentDirection !== null) {
        errors.push('expense_forbids_adjustment_direction');
      }
      break;
    }
    case 'income': {
      // Llega a una cuenta, o a una tarjeta si es una devolución o un cashback (D4): baja su deuda.
      if (txn.destination?.kind !== 'account' && txn.destination?.kind !== 'card') {
        errors.push('income_requires_account_destination');
      }
      if (txn.source !== null) {
        errors.push('income_forbids_source');
      }
      break;
    }
    case 'transfer': {
      if (txn.source?.kind !== 'account') {
        errors.push('transfer_requires_account_source');
      }
      // Destino debe ser una cuenta DISTINTA del origen.
      if (
        txn.destination?.kind !== 'account' ||
        (txn.source?.kind === 'account' && txn.source.id === txn.destination.id)
      ) {
        errors.push('transfer_requires_distinct_account_destination');
      }
      break;
    }
    case 'debt_payment': {
      if (txn.source?.kind !== 'account') {
        errors.push('debt_payment_requires_account_source');
      }
      if (txn.destination?.kind !== 'card' && txn.destination?.kind !== 'loan') {
        errors.push('debt_payment_requires_card_or_loan_destination');
      }
      break;
    }
    case 'adjustment': {
      // El ajuste reconcilia una cuenta (saldo), una tarjeta (deuda) o un crédito (saldo), §5.7.
      const kind = txn.source?.kind;
      if (kind !== 'account' && kind !== 'card' && kind !== 'loan') {
        errors.push('adjustment_requires_source');
      }
      // Debe usar la categoría de sistema "Ajuste / Reconciliación" (su id lo pone quien
      // crea el movimiento). Aquí exigimos que venga una categoría.
      if (!txn.categoryId) {
        errors.push('adjustment_requires_category');
      }
      if (txn.adjustmentDirection !== 'increase' && txn.adjustmentDirection !== 'decrease') {
        errors.push('adjustment_requires_direction');
      }
      break;
    }
  }

  // Aumentos de presupuesto ligados (§5.9): solo en ingresos; cada uno con monto entero > 0 y
  // presupuesto/mes definidos.
  if (txn.budgetBoosts && txn.budgetBoosts.length > 0) {
    if (txn.type !== 'income') {
      errors.push('budget_boosts_only_on_income');
    }
    // Una devolución a la tarjeta no es plata nueva (D14): no sube presupuestos.
    if (isCardRefund(txn)) {
      errors.push('budget_boosts_forbidden_on_card_refund');
    }
    const allValid = txn.budgetBoosts.every(
      (b) => !!b.budgetId && !!b.month && isPositiveIntegerAmount(b.amount),
    );
    if (!allValid) errors.push('budget_boost_invalid');
  }

  // Movimiento EN DIVISA (decisión 2026-07-09): las cuentas en moneda extranjera son
  // monomoneda. El monto en divisa admite decimales (la regla "entero" es solo COP), va
  // acompañado de su moneda, nunca en la pata de ORIGEN de un abono a deuda (se abona desde
  // cuentas en pesos, §5.1; el abono en divisa a una tarjeta va en la pata de destino, más abajo)
  // y su lado debe ser una CUENTA según el tipo (el signo lo deriva foreignLedger.foreignDelta).
  const foreignAmount = txn.foreignAmount ?? null;
  const hasForeignAmount = foreignAmount !== null;
  const hasForeignCurrency = !!txn.foreignCurrency;
  if (hasForeignAmount || hasForeignCurrency) {
    if (foreignAmount !== null && !(Number.isFinite(foreignAmount) && foreignAmount > 0)) {
      errors.push('foreign_amount_must_be_positive');
    }
    if (hasForeignAmount !== hasForeignCurrency) {
      errors.push('foreign_requires_currency');
    }
    if (txn.type === 'debt_payment') {
      errors.push('foreign_forbidden_on_debt_payment');
    } else if (txn.type === 'income' && txn.destination?.kind !== 'account') {
      errors.push('foreign_requires_account_side');
    } else if (
      txn.type === 'expense' &&
      txn.source?.kind !== 'account' &&
      txn.source?.kind !== 'card'
    ) {
      // Un gasto en divisa sale de una cuenta en esa moneda o de una tarjeta que cobra en ella
      // (tarjeta mixta, 2026-07-07). Solo se prohíbe si el origen no es cuenta ni tarjeta.
      errors.push('foreign_requires_account_side');
    } else if (
      txn.type === 'transfer' &&
      (txn.source?.kind !== 'account' || txn.destination?.kind !== 'account')
    ) {
      errors.push('foreign_requires_account_side');
    } else if (
      txn.type === 'adjustment' &&
      txn.source?.kind !== 'account' &&
      txn.source?.kind !== 'card'
    ) {
      // Reconciliar en divisa aplica a una cuenta o a la deuda en divisa de una tarjeta.
      errors.push('foreign_requires_account_side');
    }
  }

  // Pata de DESTINO con montos propios. En una transferencia CROSS-MONEDA (montos manuales por lado)
  // lleva su propio COP (`destinationAmount`) y, si la cuenta destino es en divisa, su monto en esa
  // moneda. En un abono a la deuda en divisa de una TARJETA (Etapa 2, PR 7, D3) lleva lo abonado en
  // esa moneda; los pesos que salieron de la cuenta son `amount`. Los montos deben ser válidos y la
  // divisa acompañar a su monto.
  const destinationAmount = txn.destinationAmount ?? null;
  if (destinationAmount !== null) {
    if (txn.type !== 'transfer') {
      errors.push('destination_amount_only_on_transfer');
    }
    if (!isPositiveIntegerAmount(destinationAmount)) {
      errors.push('destination_amount_must_be_positive');
    }
  }
  const destForeignAmount = txn.destinationForeignAmount ?? null;
  const hasDestForeignAmount = destForeignAmount !== null;
  const hasDestForeignCurrency = !!txn.destinationForeignCurrency;
  if (hasDestForeignAmount || hasDestForeignCurrency) {
    if (destForeignAmount !== null && !(Number.isFinite(destForeignAmount) && destForeignAmount > 0)) {
      errors.push('destination_foreign_amount_must_be_positive');
    }
    if (hasDestForeignAmount !== hasDestForeignCurrency) {
      errors.push('destination_foreign_requires_currency');
    }
    // El monto en divisa del destino: lo que entra a una cuenta en una transferencia, o lo que baja
    // de la deuda en esa moneda en un abono. Solo las tarjetas tienen deuda en divisa: los créditos
    // son en pesos.
    if (txn.type === 'debt_payment') {
      if (txn.destination?.kind !== 'card') errors.push('foreign_debt_payment_requires_card');
    } else if (txn.type !== 'transfer' || txn.destination?.kind !== 'account') {
      errors.push('foreign_requires_account_side');
    }
  }

  // Intereses y seguro dentro de un abono a CRÉDITO (Etapa 2, PR 9, D1): entero de pesos, ≥ 0 y sin
  // pasar del abono (si es todo el abono, el capital es 0; nunca negativo). Solo en abonos a crédito:
  // una tarjeta no tiene cuota que partir. Un 0 o null no estorba en ningún tipo (es "sin costo").
  const financeCost = txn.financeCost ?? null;
  if (financeCost !== null) {
    const amountError = financeCostAmountError(financeCost, txn.amount);
    if (amountError) errors.push(amountError);
    if (financeCost !== 0 && !isLoanPayment(txn)) {
      errors.push('finance_cost_only_on_loan_payment');
    }
  }

  // Motivo de un cuadre (D5): cada motivo crea un tipo de movimiento. Uno que no le corresponde (un
  // "No sé" que no es ajuste, una devolución que no llega a una tarjeta) se rechaza, para que lo "sin
  // explicar" y los reportes no cuenten de más ni de menos.
  if (txn.cuadre && !cuadreMatchesMovement(txn)) {
    errors.push('cuadre_reason_mismatch');
  }

  return errors;
}

/** ¿El motivo del cuadre corresponde al tipo y las patas del movimiento (D5)? */
function cuadreMatchesMovement(txn: TransactionDraft): boolean {
  switch (txn.cuadre) {
    case 'unrecorded_expense':
    case 'bank_cost':
      return txn.type === 'expense';
    case 'income':
      return txn.type === 'income' && txn.destination?.kind === 'account';
    case 'card_refund':
      return txn.type === 'income' && txn.destination?.kind === 'card';
    case 'unknown':
      return txn.type === 'adjustment';
    default:
      return true;
  }
}

/**
 * Regla del MONTO de los intereses y el seguro de un abono a crédito (D1): entero de pesos ≥ 0 y sin
 * pasar del abono. La usa `validateTransaction` y la pantalla que aún no arma el movimiento (pagar un
 * fijo), para que las dos digan lo mismo. null = válido.
 */
export function financeCostAmountError(
  financeCost: number,
  amount: number,
): 'finance_cost_must_be_non_negative_integer' | 'finance_cost_exceeds_amount' | null {
  if (!(Number.isInteger(financeCost) && financeCost >= 0)) {
    return 'finance_cost_must_be_non_negative_integer';
  }
  return financeCost > amount ? 'finance_cost_exceeds_amount' : null;
}

/**
 * Mensaje en español para mostrarle un error de validación al usuario en un formulario. Vive junto
 * a los códigos (arriba) para que agregar un código nuevo recuerde darle mensaje.
 */
export function validationErrorMessage(error: ValidationError): string {
  if (error === 'amount_must_be_positive_integer') return 'Ingresa un monto válido mayor a 0.';
  if (error === 'expense_requires_category') return 'Elige una categoría.';
  if (error === 'foreign_amount_must_be_positive') return 'Ingresa un monto en divisa mayor a 0.';
  if (error === 'foreign_requires_currency') return 'Falta la moneda del monto en divisa.';
  if (error === 'foreign_forbidden_on_debt_payment')
    return 'Los abonos a deuda se hacen desde cuentas en pesos.';
  if (error === 'foreign_requires_account_side')
    return 'Un movimiento en divisa debe usar una cuenta en esa moneda.';
  if (error === 'destination_amount_must_be_positive')
    return 'Ingresa cuánto entra a la cuenta destino (mayor a 0).';
  if (error === 'destination_foreign_amount_must_be_positive')
    return 'Ingresa el monto que entra en la moneda del destino (mayor a 0).';
  if (error === 'destination_foreign_requires_currency')
    return 'Falta la moneda del monto que entra al destino.';
  if (error === 'destination_amount_only_on_transfer')
    return 'El monto de destino solo aplica a transferencias.';
  if (error === 'foreign_debt_payment_requires_card')
    return 'Solo las tarjetas tienen deuda en otra moneda: a un crédito se abona en pesos.';
  if (error === 'finance_cost_must_be_non_negative_integer')
    return 'Los intereses y el seguro deben ser un monto en pesos de 0 o más.';
  if (error === 'finance_cost_exceeds_amount')
    return 'Los intereses y el seguro no pueden superar el abono.';
  if (error === 'finance_cost_only_on_loan_payment')
    return 'Los intereses y el seguro solo se separan en un abono a un crédito.';
  if (error === 'expense_from_loan_requires_bank_cost')
    return 'De un crédito solo se anotan intereses y seguros, desde Cuadrar.';
  if (error === 'cuadre_reason_mismatch') return 'El motivo del cuadre no corresponde al movimiento.';
  if (error === 'budget_boosts_forbidden_on_card_refund')
    return 'Una devolución a la tarjeta no sube presupuestos.';
  if (error.includes('source')) return 'Elige el medio de pago.';
  if (error.includes('destination')) return 'Elige el destino.';
  return 'Revisa los datos del movimiento.';
}

export function assertValidTransaction(txn: TransactionDraft): void {
  const errors = validateTransaction(txn);
  if (errors.length > 0) {
    throw new Error(`Transacción inválida: ${errors.join(', ')}`);
  }
}

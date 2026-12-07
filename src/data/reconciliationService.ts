// Reconciliación de cuentas, tarjetas y créditos (CLAUDE.md §5.7). Los saldos/deudas NO se
// editan: el usuario dice "el valor real es X" y se crea un movimiento de AJUSTE por el desfase,
// que pasa por transactionService (ajusta el valor de forma atómica). Usa la categoría de sistema
// "Ajuste / Reconciliación" para no contaminar los reportes de gasto.
import { categoriesCol } from './collections';
import { listAll } from './crud';
import { ADJUSTMENT_CATEGORY_NAME } from './categoryRepository';
import { createTransaction } from './transactionService';
import {
  buildForeignReconciliationAdjustment,
  buildReconciliationAdjustment,
} from '../domain/reconciliation';
import { copPerUnit } from '../domain/currencyConversion';
import { nowTimestamp } from '../lib/date';
import type { Account, CreditCard, EntityRef, Loan } from '../domain/types';
import type { ExchangeRateTable } from '../domain/ExchangeRateTable';

/** Busca el id de la categoría de sistema de ajustes (sembrada en el primer login, §6). */
export async function getAdjustmentCategoryId(uid: string): Promise<string> {
  const categories = await listAll(categoriesCol(uid));
  const adjustment = categories.find((c) => c.isSystem && c.name === ADJUSTMENT_CATEGORY_NAME);
  if (!adjustment) {
    throw new Error('No existe la categoría de sistema "Ajuste / Reconciliación".');
  }
  return adjustment.id;
}

/**
 * Reconcilia una entidad (cuenta/tarjeta/crédito) llevando su valor registrado al real. Crea el
 * movimiento de ajuste por el desfase (increase o decrease) y devuelve true; si no hay desfase,
 * no hace nada y devuelve false.
 */
async function reconcileEntity(
  uid: string,
  source: EntityRef,
  registeredValue: number,
  realValue: number,
  note?: string | null,
): Promise<boolean> {
  const adjustmentCategoryId = await getAdjustmentCategoryId(uid);
  const draft = buildReconciliationAdjustment(registeredValue, realValue, {
    source,
    adjustmentCategoryId,
    date: nowTimestamp(),
    note: note ?? null,
  });
  if (!draft) return false; // valor real = registrado: nada que ajustar
  await createTransaction(uid, draft);
  return true;
}

/**
 * Reconcilia el SALDO de una cuenta en pesos (§5.7). Una cuenta en divisa se reconcilia en su moneda
 * (`reconcileAccountForeign`): un ajuste en pesos quedaría en pesos sobre ella y su saldo visible no
 * cambiaría (Etapa 2, PR 3; la pantalla ya no lo ofrece desde el PR 2).
 */
export async function reconcileAccount(
  uid: string,
  account: Account,
  realBalance: number,
  note?: string | null,
): Promise<boolean> {
  if (account.foreignCurrency) {
    throw new Error(
      `${account.name} es una cuenta en ${account.foreignCurrency}: se reconcilia en esa moneda.`,
    );
  }
  return reconcileEntity(
    uid,
    { kind: 'account', id: account.id },
    account.cachedBalance,
    realBalance,
    note,
  );
}

/**
 * Reconcilia una cuenta en MONEDA EXTRANJERA (decisión 2026-07-09): el usuario dice "el saldo
 * real es X USD" y se crea UN movimiento de ajuste EN LA DIVISA (foreignAmount = |Δ|), cuyo
 * `amount` COP es la conversión del día. `createTransaction` aplica en un solo batch atómico
 * tanto el delta en divisa (foreignAmount de la cuenta, la fuente de verdad) como el delta COP
 * (cachedBalance, el ledger interno): nada queda a medias.
 */
export async function reconcileAccountForeign(
  uid: string,
  account: Account,
  realForeign: number,
  table: ExchangeRateTable,
  note?: string | null,
): Promise<boolean> {
  if (!account.foreignCurrency) {
    throw new Error(`La cuenta "${account.name}" no tiene moneda extranjera.`);
  }
  const rate = copPerUnit(table, account.foreignCurrency);
  if (rate === null) {
    throw new Error(`No hay tasa disponible para ${account.foreignCurrency}.`);
  }
  const adjustmentCategoryId = await getAdjustmentCategoryId(uid);
  const draft = buildForeignReconciliationAdjustment(
    account.foreignAmount ?? 0,
    realForeign,
    account.foreignCurrency,
    rate,
    {
      source: { kind: 'account', id: account.id },
      adjustmentCategoryId,
      date: nowTimestamp(),
      note: note?.trim() ? note : null,
    },
  );
  if (!draft) return false; // saldo en divisa igual al registrado: nada que ajustar
  await createTransaction(uid, draft);
  return true;
}

/** Reconcilia la DEUDA COP de una tarjeta de crédito (§5.5, §5.7). */
export const reconcileCard = (
  uid: string,
  card: CreditCard,
  realDebt: number,
  note?: string | null,
): Promise<boolean> =>
  reconcileEntity(uid, { kind: 'card', id: card.id }, card.cachedDebt, realDebt, note);

/**
 * Reconcilia la DEUDA EN UNA DIVISA de una tarjeta multimoneda (2026-07-07): el usuario dice "la
 * deuda real en USD es X" y se crea UN ajuste EN ESA DIVISA (foreignAmount = |Δ|; dirección
 * 'increase' = más deuda). `createTransaction` mueve `foreignDebts[currency]` en un batch atómico y
 * NO toca la deuda COP (`cachedDebt`): los pools por moneda son independientes. Sirve también para
 * FIJAR la deuda de una moneda nueva (registrada = 0 → el ajuste la crea).
 */
export async function reconcileCardForeign(
  uid: string,
  card: CreditCard,
  currency: string,
  realForeign: number,
  table: ExchangeRateTable,
  note?: string | null,
): Promise<boolean> {
  const rate = copPerUnit(table, currency);
  if (rate === null) {
    throw new Error(`No hay tasa disponible para ${currency}.`);
  }
  const adjustmentCategoryId = await getAdjustmentCategoryId(uid);
  const registered = card.foreignDebts?.[currency] ?? 0;
  const draft = buildForeignReconciliationAdjustment(registered, realForeign, currency, rate, {
    source: { kind: 'card', id: card.id },
    adjustmentCategoryId,
    date: nowTimestamp(),
    note: note?.trim() ? note : null,
  });
  if (!draft) return false; // deuda en esa divisa igual a la registrada: nada que ajustar
  await createTransaction(uid, draft);
  return true;
}

/** Reconcilia el SALDO pendiente de un crédito (§5.6, §5.7). */
export const reconcileLoan = (
  uid: string,
  loan: Loan,
  realBalance: number,
  note?: string | null,
): Promise<boolean> =>
  reconcileEntity(uid, { kind: 'loan', id: loan.id }, loan.cachedBalance, realBalance, note);

// Moneda de las cuentas (decisión 2026-07-09, CLAUDE.md §5.1; Etapa 2, PR 2). Lógica PURA.
//
// Una cuenta en divisa es MONOMONEDA: su saldo visible sale de `foreignAmount`, que solo mueven los
// movimientos en esa divisa. Un movimiento en pesos sobre una cuenta en dólares baja el ledger COP
// interno pero NO el saldo que se muestra: la plata "sale" sin que la cuenta lo note (causa de
// descuadre). Por eso:
//   - un movimiento en pesos no usa una cuenta en divisa;
//   - un movimiento en divisa usa una cuenta de su MISMA moneda.
// Las tarjetas no entran: un gasto con tarjeta puede cobrarse en cualquier moneda (2026-07-07).
//
// Va APARTE de `validateTransaction` porque necesita conocer las cuentas (la validación solo ve el
// borrador). Quien guarda un movimiento con cuentas elegidas por el dueño la llama antes de guardar.
import type { Account, EntityRef, TransactionDraft } from './types';

export type AccountCurrencyError =
  | 'peso_movement_on_foreign_account'
  | 'foreign_movement_on_other_currency_account';

export type AccountSide = 'source' | 'destination';

type CurrencyTxn = Pick<
  TransactionDraft,
  | 'type'
  | 'source'
  | 'destination'
  | 'foreignCurrency'
  | 'destinationAmount'
  | 'destinationForeignCurrency'
>;

type CurrencyAccount = Pick<Account, 'id' | 'foreignCurrency'>;

/** La cuenta es en pesos (no tiene divisa). */
export function isPesoAccount(account: Pick<Account, 'foreignCurrency'>): boolean {
  return !account.foreignCurrency;
}

/**
 * Solo las cuentas en pesos, en el mismo orden. Son las únicas que pueden pagar lo que es en pesos:
 * abonos a deuda y fijos (las deudas y los fijos son COP).
 */
export function pesoAccounts<T extends Pick<Account, 'foreignCurrency'>>(accounts: T[]): T[] {
  return accounts.filter(isPesoAccount);
}

/**
 * Moneda en la que el movimiento usa la cuenta de un lado (null = pesos). `foreignCurrency` describe
 * la pata de origen (y la cuenta destino de un ingreso); en una transferencia entre monedas
 * (`destinationAmount` presente) el destino lleva su propia moneda. Una transferencia sin montos
 * por lado es de una sola moneda: el destino comparte la del origen.
 */
export function movementCurrencyOn(txn: CurrencyTxn, side: AccountSide): string | null {
  const isCrossTransfer = txn.type === 'transfer' && txn.destinationAmount != null;
  if (side === 'destination' && isCrossTransfer) return txn.destinationForeignCurrency || null;
  return txn.foreignCurrency || null;
}

function isSameAccount(ref: EntityRef | null | undefined, accountId: string): boolean {
  return ref?.kind === 'account' && ref.id === accountId;
}

/**
 * Errores de moneda del movimiento contra sus cuentas (vacío = válido).
 *
 * `previous` es el movimiento tal como estaba, al editar. Antes de esta regla se anotaron movimientos
 * en pesos sobre cuentas en dólares (abonos a crédito, fijos con medio en dólares): deben poder
 * corregirse o borrarse, así que un lado que conserva su cuenta Y su moneda no se revisa. La regla
 * aplica a las altas, a los cambios de cuenta y a los cambios de moneda (p.ej. pasar un gasto en
 * dólares a abono, que es en pesos, sobre la misma cuenta).
 *
 * Una cuenta que no está en `accounts` no se juzga: quien llama espera a que carguen las cuentas.
 */
export function checkAccountCurrencies(
  txn: CurrencyTxn,
  accounts: CurrencyAccount[],
  previous: CurrencyTxn | null = null,
): AccountCurrencyError[] {
  const errors: AccountCurrencyError[] = [];
  const sides: AccountSide[] = ['source', 'destination'];
  for (const side of sides) {
    const ref = txn[side];
    if (ref?.kind !== 'account') continue;
    const movementCurrency = movementCurrencyOn(txn, side);
    const unchanged =
      previous !== null &&
      isSameAccount(previous[side], ref.id) &&
      movementCurrencyOn(previous, side) === movementCurrency;
    if (unchanged) continue;
    const account = accounts.find((a) => a.id === ref.id);
    if (!account) continue;
    const accountCurrency = account.foreignCurrency || null;
    if (accountCurrency === movementCurrency) continue;
    const error: AccountCurrencyError =
      movementCurrency === null
        ? 'peso_movement_on_foreign_account'
        : 'foreign_movement_on_other_currency_account';
    if (!errors.includes(error)) errors.push(error);
  }
  return errors;
}

/** Mensaje en español para el dueño (sin nombres de cuentas: el código va al registro de uso). */
export function accountCurrencyErrorMessage(error: AccountCurrencyError): string {
  if (error === 'peso_movement_on_foreign_account') {
    return 'Esa cuenta es en otra moneda y este movimiento es en pesos: elige una cuenta en pesos.';
  }
  return 'Un movimiento en divisa debe usar una cuenta en su misma moneda.';
}

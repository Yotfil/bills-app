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

/**
 * Al editar: ¿este lado sigue siendo el que se anotó? Lo es si el movimiento conserva su TIPO y, en
 * ese lado, la misma cuenta. El tipo cuenta: pasar un gasto viejo en pesos a abono o a transferencia
 * sobre la misma cuenta en dólares movería plata a otro lado sin que baje el saldo en dólares.
 */
function keepsRecordedSide(
  previous: CurrencyTxn | null,
  type: CurrencyTxn['type'],
  side: AccountSide,
  accountId: string,
): previous is CurrencyTxn {
  if (previous === null || previous.type !== type) return false;
  const before = previous[side];
  return before?.kind === 'account' && before.id === accountId;
}

/**
 * Moneda con que un movimiento de tipo `type` usa lo elegido en un lado (null = pesos, o no es una
 * cuenta). Es la que el formulario usa para pedir el monto, con el MISMO criterio que la regla de
 * abajo: al editar (`previous`), el lado que sigue siendo el que se anotó conserva la moneda con que
 * se anotó, para que un movimiento viejo en pesos sobre una cuenta en dólares se corrija en pesos.
 * Al cambiar de cuenta o de tipo manda la moneda de la cuenta.
 */
export function accountSideCurrency(
  type: CurrencyTxn['type'],
  side: AccountSide,
  ref: EntityRef | null,
  accounts: CurrencyAccount[],
  previous: CurrencyTxn | null = null,
): string | null {
  if (ref?.kind !== 'account') return null;
  if (keepsRecordedSide(previous, type, side, ref.id)) return movementCurrencyOn(previous, side);
  return accounts.find((a) => a.id === ref.id)?.foreignCurrency || null;
}

/**
 * Errores de moneda del movimiento contra sus cuentas (vacío = válido).
 *
 * `previous` es el movimiento tal como estaba, al editar. Antes de esta regla se anotaron movimientos
 * en pesos sobre cuentas en dólares (abonos a crédito, fijos con medio en dólares): deben poder
 * corregirse o borrarse, así que un lado que conserva su tipo, su cuenta Y su moneda no se revisa. La
 * regla aplica a las altas y a los cambios de cuenta, de tipo o de moneda (p.ej. pasar un gasto a
 * abono, que es en pesos, sobre la misma cuenta en dólares).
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
      keepsRecordedSide(previous, txn.type, side, ref.id) &&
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

/**
 * Por qué no se puede pagar un fijo o una cuota desde esta cuenta (null = sí se puede). Los fijos y
 * las deudas son en pesos (§5.1): desde una cuenta en divisa el pago quedaría en pesos sobre ella y su
 * saldo visible no bajaría. Una cuenta que no se encontró tampoco sirve: el pago la dejaría a medias.
 * El mensaje nombra la cuenta: es para la pantalla, nunca para el registro de uso.
 */
export function fixedPaymentAccountError(
  account: Pick<Account, 'name' | 'foreignCurrency'> | null,
): string | null {
  if (!account) return 'No se encontró la cuenta del pago: elige otro medio en Fijos.';
  if (!isPesoAccount(account)) {
    return (
      `${account.name} es una cuenta en ${account.foreignCurrency} y los fijos se pagan en ` +
      'pesos: cambia su medio de pago en Fijos.'
    );
  }
  return null;
}

/** Mensaje en español para el dueño (sin nombres de cuentas: el código va al registro de uso). */
export function accountCurrencyErrorMessage(error: AccountCurrencyError): string {
  if (error === 'peso_movement_on_foreign_account') {
    return 'Esa cuenta es en otra moneda y este movimiento es en pesos: elige una cuenta en pesos.';
  }
  return 'Un movimiento en divisa debe usar una cuenta en su misma moneda.';
}

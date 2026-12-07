import { describe, it, expect } from 'vitest';
import {
  accountCurrencyErrorMessage,
  accountSideCurrency,
  checkAccountCurrencies,
  fixedPaymentAccountError,
  isPesoAccount,
  movementCurrencyOn,
  pesoAccounts,
} from '../accountCurrency';
import { accountRef, cardRef, loanRef, makeAccount, makeTxn } from './fixtures';

// Etapa 2, PR 2 — Una cuenta en divisa es MONOMONEDA (§5.1): un movimiento en pesos no usa una
// cuenta en dólares, y uno en divisa usa una cuenta de su misma moneda.

const pesos = makeAccount({ id: 'cop-1', name: 'Bancolombia' });
const pesos2 = makeAccount({ id: 'cop-2', name: 'Nequi' });
const dolares = makeAccount({
  id: 'usd-1',
  name: 'Global66',
  foreignCurrency: 'USD',
  foreignAmount: 100,
});
const euros = makeAccount({ id: 'eur-1', name: 'Wise', foreignCurrency: 'EUR', foreignAmount: 50 });
const accounts = [pesos, pesos2, dolares, euros];

describe('cuentas en pesos', () => {
  it('isPesoAccount distingue la cuenta en pesos de la cuenta en divisa', () => {
    expect(isPesoAccount(pesos)).toBe(true);
    expect(isPesoAccount(dolares)).toBe(false);
  });

  it('pesoAccounts deja solo las cuentas en pesos, en el mismo orden', () => {
    expect(pesoAccounts(accounts).map((a) => a.id)).toEqual(['cop-1', 'cop-2']);
  });
});

describe('checkAccountCurrencies — altas', () => {
  it('acepta un gasto en pesos desde una cuenta en pesos', () => {
    expect(checkAccountCurrencies(makeTxn({ source: accountRef('cop-1') }), accounts)).toEqual([]);
  });

  it('rechaza un gasto en pesos desde una cuenta en dólares', () => {
    expect(checkAccountCurrencies(makeTxn({ source: accountRef('usd-1') }), accounts)).toEqual([
      'peso_movement_on_foreign_account',
    ]);
  });

  it('acepta un gasto en dólares desde la cuenta en dólares', () => {
    const txn = makeTxn({ source: accountRef('usd-1'), foreignCurrency: 'USD', foreignAmount: 10 });
    expect(checkAccountCurrencies(txn, accounts)).toEqual([]);
  });

  it('rechaza un gasto en dólares desde una cuenta en pesos o en otra divisa', () => {
    const enPesos = makeTxn({
      source: accountRef('cop-1'),
      foreignCurrency: 'USD',
      foreignAmount: 10,
    });
    const enEuros = makeTxn({
      source: accountRef('eur-1'),
      foreignCurrency: 'USD',
      foreignAmount: 10,
    });
    expect(checkAccountCurrencies(enPesos, accounts)).toEqual([
      'foreign_movement_on_other_currency_account',
    ]);
    expect(checkAccountCurrencies(enEuros, accounts)).toEqual([
      'foreign_movement_on_other_currency_account',
    ]);
  });

  it('no revisa la tarjeta: un gasto con tarjeta puede ser en cualquier moneda', () => {
    const txn = makeTxn({ source: cardRef('tc-1'), foreignCurrency: 'USD', foreignAmount: 10 });
    expect(checkAccountCurrencies(txn, accounts)).toEqual([]);
  });

  it('un ingreso revisa la cuenta destino', () => {
    const enPesosADolares = makeTxn({
      type: 'income',
      source: null,
      destination: accountRef('usd-1'),
      categoryId: null,
    });
    const enDolaresADolares = makeTxn({
      type: 'income',
      source: null,
      destination: accountRef('usd-1'),
      categoryId: null,
      foreignCurrency: 'USD',
      foreignAmount: 500,
    });
    expect(checkAccountCurrencies(enPesosADolares, accounts)).toEqual([
      'peso_movement_on_foreign_account',
    ]);
    expect(checkAccountCurrencies(enDolaresADolares, accounts)).toEqual([]);
  });

  it('rechaza un abono a crédito o tarjeta desde una cuenta en dólares', () => {
    const aCredito = makeTxn({
      type: 'debt_payment',
      source: accountRef('usd-1'),
      destination: loanRef('carro'),
      categoryId: null,
    });
    const aTarjeta = makeTxn({
      type: 'debt_payment',
      source: accountRef('usd-1'),
      destination: cardRef('tc-1'),
      categoryId: null,
    });
    expect(checkAccountCurrencies(aCredito, accounts)).toEqual([
      'peso_movement_on_foreign_account',
    ]);
    expect(checkAccountCurrencies(aTarjeta, accounts)).toEqual([
      'peso_movement_on_foreign_account',
    ]);
  });

  it('acepta un abono desde una cuenta en pesos', () => {
    const txn = makeTxn({
      type: 'debt_payment',
      source: accountRef('cop-1'),
      destination: loanRef('carro'),
      categoryId: null,
    });
    expect(checkAccountCurrencies(txn, accounts)).toEqual([]);
  });

  // Etapa 2, PR 7 (D3): el abono a la deuda en dólares de una tarjeta sale de una cuenta en PESOS (los
  // pesos que salieron); los dólares son de la tarjeta, no de la cuenta.
  it('abono a la deuda en dólares de una tarjeta: sale de una cuenta en pesos', () => {
    const usdPayment = (accountId: string) =>
      makeTxn({
        type: 'debt_payment',
        source: accountRef(accountId),
        destination: cardRef('tc'),
        categoryId: null,
        destinationForeignCurrency: 'USD',
        destinationForeignAmount: 120.5,
      });
    expect(checkAccountCurrencies(usdPayment('cop-1'), accounts)).toEqual([]);
    expect(checkAccountCurrencies(usdPayment('usd-1'), accounts)).toEqual([
      'peso_movement_on_foreign_account',
    ]);
  });

  it('transferencia en la misma moneda: las dos cuentas deben ser de esa moneda', () => {
    const pesosAPesos = makeTxn({
      type: 'transfer',
      source: accountRef('cop-1'),
      destination: accountRef('cop-2'),
      categoryId: null,
    });
    // Sin montos por lado, la transferencia se trata como de una sola moneda: la cuenta en dólares
    // del destino no puede recibir pesos.
    const pesosADolaresSinMontos = makeTxn({
      type: 'transfer',
      source: accountRef('cop-1'),
      destination: accountRef('usd-1'),
      categoryId: null,
    });
    expect(checkAccountCurrencies(pesosAPesos, accounts)).toEqual([]);
    expect(checkAccountCurrencies(pesosADolaresSinMontos, accounts)).toEqual([
      'peso_movement_on_foreign_account',
    ]);
  });

  it('transferencia entre monedas: cada pata se revisa con su propia moneda', () => {
    const pesosADolares = makeTxn({
      type: 'transfer',
      source: accountRef('cop-1'),
      destination: accountRef('usd-1'),
      categoryId: null,
      amount: 400_000,
      destinationAmount: 400_000,
      destinationForeignCurrency: 'USD',
      destinationForeignAmount: 100,
    });
    const dolaresAPesos = makeTxn({
      type: 'transfer',
      source: accountRef('usd-1'),
      destination: accountRef('cop-1'),
      categoryId: null,
      foreignCurrency: 'USD',
      foreignAmount: 100,
      destinationAmount: 400_000,
    });
    const destinoEquivocado = makeTxn({
      type: 'transfer',
      source: accountRef('cop-1'),
      destination: accountRef('eur-1'),
      categoryId: null,
      destinationAmount: 400_000,
      destinationForeignCurrency: 'USD',
      destinationForeignAmount: 100,
    });
    expect(checkAccountCurrencies(pesosADolares, accounts)).toEqual([]);
    expect(checkAccountCurrencies(dolaresAPesos, accounts)).toEqual([]);
    expect(checkAccountCurrencies(destinoEquivocado, accounts)).toEqual([
      'foreign_movement_on_other_currency_account',
    ]);
  });

  it('un ajuste en pesos no puede ir a una cuenta en dólares', () => {
    const txn = makeTxn({
      type: 'adjustment',
      source: accountRef('usd-1'),
      categoryId: 'cat-ajuste',
      adjustmentDirection: 'increase',
    });
    expect(checkAccountCurrencies(txn, accounts)).toEqual(['peso_movement_on_foreign_account']);
  });

  it('no juzga una cuenta que no está en la lista', () => {
    expect(checkAccountCurrencies(makeTxn({ source: accountRef('borrada') }), accounts)).toEqual(
      [],
    );
  });
});

describe('checkAccountCurrencies — edición', () => {
  // Antes de esta regla se anotaron movimientos en pesos sobre cuentas en dólares (abonos a crédito,
  // fijos con medio en dólares). Deben poder corregirse o borrarse: la regla solo aplica a las altas
  // y a los cambios de cuenta.
  const viejoEnPesosSobreDolares = makeTxn({
    type: 'debt_payment',
    source: accountRef('usd-1'),
    destination: loanRef('carro'),
    categoryId: null,
  });

  it('deja editar un movimiento viejo que conserva su cuenta', () => {
    const editado = { ...viejoEnPesosSobreDolares, note: 'corregido', amount: 2_000 };
    expect(checkAccountCurrencies(editado, accounts, viejoEnPesosSobreDolares)).toEqual([]);
  });

  it('pasarlo a una cuenta en pesos también vale', () => {
    const editado = { ...viejoEnPesosSobreDolares, source: accountRef('cop-1') };
    expect(checkAccountCurrencies(editado, accounts, viejoEnPesosSobreDolares)).toEqual([]);
  });

  it('cambiar a OTRA cuenta en dólares sí se revisa', () => {
    const anterior = makeTxn({ source: accountRef('cop-1') });
    const editado = makeTxn({ source: accountRef('usd-1') });
    expect(checkAccountCurrencies(editado, accounts, anterior)).toEqual([
      'peso_movement_on_foreign_account',
    ]);
  });

  it('cambiar la moneda sobre la misma cuenta se revisa (gasto en dólares → abono en pesos)', () => {
    const anterior = makeTxn({
      source: accountRef('usd-1'),
      foreignCurrency: 'USD',
      foreignAmount: 10,
    });
    const editado = makeTxn({
      type: 'debt_payment',
      source: accountRef('usd-1'),
      destination: loanRef('carro'),
      categoryId: null,
    });
    expect(checkAccountCurrencies(editado, accounts, anterior)).toEqual([
      'peso_movement_on_foreign_account',
    ]);
  });

  // El lado "no cambió" solo si el movimiento sigue siendo del mismo tipo: pasar un gasto viejo a
  // abono o a transferencia crearía plata en otro lado sin que baje el saldo en dólares.
  const gastoViejoEnPesos = makeTxn({ source: accountRef('usd-1') });

  it('cambiar el tipo de un movimiento viejo se revisa (gasto en pesos → abono)', () => {
    const editado = makeTxn({
      type: 'debt_payment',
      source: accountRef('usd-1'),
      destination: loanRef('carro'),
      categoryId: null,
    });
    expect(checkAccountCurrencies(editado, accounts, gastoViejoEnPesos)).toEqual([
      'peso_movement_on_foreign_account',
    ]);
  });

  it('cambiar el tipo de un movimiento viejo se revisa (gasto en pesos → transferencia)', () => {
    const editado = makeTxn({
      type: 'transfer',
      source: accountRef('usd-1'),
      destination: accountRef('cop-1'),
      categoryId: null,
    });
    expect(checkAccountCurrencies(editado, accounts, gastoViejoEnPesos)).toEqual([
      'peso_movement_on_foreign_account',
    ]);
  });

  it('un gasto viejo en pesos sobre la cuenta en dólares puede pasar a dólares', () => {
    const anterior = makeTxn({ source: accountRef('usd-1') });
    const editado = makeTxn({
      source: accountRef('usd-1'),
      foreignCurrency: 'USD',
      foreignAmount: 10,
    });
    expect(checkAccountCurrencies(editado, accounts, anterior)).toEqual([]);
  });

  it('la excepción es por lado: mover la cuenta del origen al destino se revisa', () => {
    const anterior = makeTxn({
      type: 'transfer',
      source: accountRef('usd-1'),
      destination: accountRef('cop-1'),
      categoryId: null,
    });
    const editado = makeTxn({
      type: 'transfer',
      source: accountRef('cop-1'),
      destination: accountRef('usd-1'),
      categoryId: null,
    });
    expect(checkAccountCurrencies(editado, accounts, anterior)).toEqual([
      'peso_movement_on_foreign_account',
    ]);
  });
});

describe('movementCurrencyOn', () => {
  it('el origen y el destino de un ingreso usan la moneda del movimiento', () => {
    const ingreso = makeTxn({
      type: 'income',
      source: null,
      destination: accountRef('usd-1'),
      categoryId: null,
      foreignCurrency: 'USD',
      foreignAmount: 10,
    });
    expect(movementCurrencyOn(ingreso, 'destination')).toBe('USD');
    expect(movementCurrencyOn(makeTxn(), 'source')).toBeNull();
  });

  it('en una transferencia entre monedas el destino lleva su propia moneda', () => {
    const txn = makeTxn({
      type: 'transfer',
      source: accountRef('cop-1'),
      destination: accountRef('usd-1'),
      categoryId: null,
      destinationAmount: 400_000,
      destinationForeignCurrency: 'USD',
      destinationForeignAmount: 100,
    });
    expect(movementCurrencyOn(txn, 'source')).toBeNull();
    expect(movementCurrencyOn(txn, 'destination')).toBe('USD');
  });
});

describe('accountSideCurrency', () => {
  const viejo = makeTxn({ source: accountRef('usd-1') }); // gasto en pesos sobre la cuenta en dólares

  it('un movimiento nuevo usa la moneda de la cuenta', () => {
    expect(accountSideCurrency('expense', 'source', accountRef('usd-1'), accounts)).toBe('USD');
    expect(accountSideCurrency('expense', 'source', accountRef('cop-1'), accounts)).toBeNull();
  });

  it('lo que no es una cuenta (o no hay nada elegido) no tiene moneda', () => {
    expect(accountSideCurrency('expense', 'source', null, accounts)).toBeNull();
    expect(
      accountSideCurrency('expense', 'source', { kind: 'card', id: 'tc' }, accounts),
    ).toBeNull();
  });

  it('al editar, el lado que conserva tipo y cuenta conserva la moneda con que se anotó', () => {
    expect(
      accountSideCurrency('expense', 'source', accountRef('usd-1'), accounts, viejo),
    ).toBeNull();
  });

  it('al cambiar de cuenta manda la moneda de la cuenta nueva', () => {
    expect(accountSideCurrency('expense', 'source', accountRef('eur-1'), accounts, viejo)).toBe(
      'EUR',
    );
  });

  it('al cambiar de tipo manda la moneda de la cuenta', () => {
    expect(accountSideCurrency('transfer', 'source', accountRef('usd-1'), accounts, viejo)).toBe(
      'USD',
    );
  });

  it('una cuenta que no está en la lista conserva la moneda anotada o cuenta como pesos', () => {
    const enDolares = makeTxn({ source: accountRef('otra'), foreignCurrency: 'USD' });
    expect(accountSideCurrency('expense', 'source', accountRef('otra'), accounts, enDolares)).toBe(
      'USD',
    );
    expect(accountSideCurrency('expense', 'source', accountRef('otra'), accounts)).toBeNull();
  });
});

describe('accountCurrencyErrorMessage', () => {
  it('da un mensaje en español para cada error', () => {
    expect(accountCurrencyErrorMessage('peso_movement_on_foreign_account')).toMatch(/pesos/);
    expect(accountCurrencyErrorMessage('foreign_movement_on_other_currency_account')).toMatch(
      /misma moneda/,
    );
  });
});

// Etapa 2, PR 3: los fijos y las cuotas son en pesos; el pago no sale de una cuenta en divisa ni de
// una cuenta que ya no existe (antes "Pagar cuota" pagaba igual si no encontraba la cuenta).
describe('fixedPaymentAccountError', () => {
  it('una cuenta en pesos sirve', () => {
    expect(fixedPaymentAccountError(pesos)).toBeNull();
  });

  it('una cuenta en dólares no sirve y lo explica con su nombre', () => {
    expect(fixedPaymentAccountError(dolares)).toMatch(/Global66 es una cuenta en USD/);
  });

  it('una cuenta que no se encontró no sirve', () => {
    expect(fixedPaymentAccountError(null)).toMatch(/No se encontró la cuenta/);
  });
});

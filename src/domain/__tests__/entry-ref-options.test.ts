import { describe, it, expect } from 'vitest';
import { buildEntryRefLists, entryRefChoices, keepIfOffered } from '../entryRefOptions';
import { accountRef, cardRef, loanRef, makeAccount, makeCard, makeLoan } from './fixtures';

// Medios que ofrece la pantalla Anotar (CLAUDE.md §16.1). Lo que la maqueta no cubre (cuentas en
// divisa) se anota desde "Más opciones" con el formulario completo (decisión 2 de la Etapa 1).
const nequi = makeAccount({ id: 'nequi', name: 'Nequi', sortOrder: 1 });
const ahorros = makeAccount({ id: 'ahorros', name: 'Ahorros', sortOrder: 0 });
const bolsa = makeAccount({ id: 'bolsa', name: 'Bolsa', sortOrder: 0, savingsBucket: true });
const usd = makeAccount({ id: 'usd', name: 'Global66', foreignCurrency: 'USD' });
const vieja = makeAccount({ id: 'vieja', name: 'Vieja', archived: true });
const tc = makeCard({ id: 'tc', name: 'Davivienda' });
const tcVieja = makeCard({ id: 'tc-vieja', name: 'Vieja', archived: true });
const carro = makeLoan({ id: 'carro', name: 'Carro' });
const pagado = makeLoan({ id: 'pagado', name: 'Pagado', archived: true });

const options = buildEntryRefLists({
  accounts: [nequi, usd, bolsa, vieja, ahorros],
  cards: [tcVieja, tc],
  loans: [pagado, carro],
});
const ids = (list: { ref: { id: string } }[]) => list.map((o) => o.ref.id);

describe('buildEntryRefLists', () => {
  it('ofrece solo cuentas en pesos y activas: primero las de uso, luego las de ahorro', () => {
    expect(ids(options.accounts)).toEqual(['ahorros', 'nequi', 'bolsa']);
  });

  it('un gasto sale de una cuenta o de una tarjeta activa', () => {
    expect(ids(options.expenseSources)).toEqual(['ahorros', 'nequi', 'bolsa', 'tc']);
    expect(options.expenseSources.at(-1)).toEqual({ ref: cardRef('tc'), label: 'Davivienda (TC)' });
  });

  it('un abono va a una tarjeta o a un crédito activo', () => {
    expect(options.debts).toEqual([
      { ref: cardRef('tc'), label: 'Davivienda (TC)' },
      { ref: loanRef('carro'), label: 'Carro (crédito)' },
    ]);
  });
});

describe('entryRefChoices', () => {
  it('gasto: sale de cuenta o tarjeta; no tiene destino', () => {
    const choices = entryRefChoices('expense', options);
    expect(choices.source).toBe(options.expenseSources);
    expect(choices.destination).toBeNull();
  });

  it('ingreso: llega a una cuenta; no tiene origen', () => {
    const choices = entryRefChoices('income', options);
    expect(choices.source).toBeNull();
    expect(choices.destination).toBe(options.accounts);
  });

  it('transferencia: de una cuenta a otra cuenta', () => {
    const choices = entryRefChoices('transfer', options);
    expect(choices.source).toBe(options.accounts);
    expect(choices.destination).toBe(options.accounts);
  });

  it('abono: sale de una cuenta y abona a una deuda', () => {
    const choices = entryRefChoices('debt_payment', options);
    expect(choices.source).toBe(options.accounts);
    expect(choices.destination).toBe(options.debts);
  });
});

describe('keepIfOffered', () => {
  it('conserva un medio que se ofrece', () => {
    expect(keepIfOffered(accountRef('nequi'), options.accounts)).toEqual(accountRef('nequi'));
  });

  it('un medio recordado que ya no se ofrece cuenta como sin elegir', () => {
    expect(keepIfOffered(accountRef('vieja'), options.accounts)).toBeNull(); // archivada
    expect(keepIfOffered(accountRef('usd'), options.accounts)).toBeNull(); // en divisa
    expect(keepIfOffered(cardRef('tc'), options.accounts)).toBeNull(); // otro tipo de medio
    expect(keepIfOffered(null, options.accounts)).toBeNull();
  });

  it('sin lista (el tipo no usa ese lado) siempre es null', () => {
    expect(keepIfOffered(accountRef('nequi'), null)).toBeNull();
  });
});

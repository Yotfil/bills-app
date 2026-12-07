import { describe, it, expect } from 'vitest';
import type { Timestamp } from 'firebase/firestore';
import {
  buildQuickEntryInput,
  effectiveAntojo,
  fillFromMemory,
  initialQuickEntry,
  quickEntryBlocker,
  quickEntryReducer,
  withUsableRefs,
  type QuickEntryFill,
  type QuickEntryState,
} from '../quickEntry';
import { buildEntryRefLists } from '../entryRefOptions';
import type { ConceptMemoryEntry } from '../conceptMemory';
import { accountRef, cardRef, loanRef, makeAccount, makeCard, makeLoan } from './fixtures';

// CLAUDE.md §16.1 — Pantalla Anotar: el formulario corto de la maqueta (`anotar()`/`refreshForm()`).
// El reducer guarda lo que el dueño va eligiendo; la sugerencia de antojo y los medios válidos se
// derivan al leer, para que nunca queden viejos.
const nequi = accountRef('nequi');
const ahorros = accountRef('ahorros');
const tc = cardRef('tc');
const lists = buildEntryRefLists({
  accounts: [
    makeAccount({ id: 'nequi', name: 'Nequi' }),
    makeAccount({ id: 'ahorros', name: 'Ahorros' }),
    makeAccount({ id: 'usd', name: 'Global66', foreignCurrency: 'USD' }),
  ],
  cards: [makeCard({ id: 'tc', name: 'Davivienda' })],
  loans: [makeLoan({ id: 'carro', name: 'Carro' })],
});

const base = initialQuickEntry({ source: nequi, destination: null });
const run = (state: QuickEntryState, ...actions: Parameters<typeof quickEntryReducer>[1][]) =>
  actions.reduce(quickEntryReducer, state);

const cafeFill: QuickEntryFill = {
  concept: 'Café',
  categoryId: 'cat-comidas',
  source: tc,
  amount: 9_500,
};

describe('initialQuickEntry', () => {
  it('abre siempre en Gasto, hoy, vacío y con el medio recordado', () => {
    expect(base).toEqual({
      type: 'expense',
      amount: '',
      concept: '',
      categoryId: null,
      categoryTouched: false,
      categoryFromConcept: false,
      source: nequi,
      destination: null,
      antojoChoice: null,
      daysAgo: 0,
    });
  });

  it('sin nada recordado, sin medio', () => {
    expect(initialQuickEntry(null).source).toBeNull();
  });
});

describe('quickEntryReducer', () => {
  it('cambiar de tipo trae los medios recordados de ese tipo y conserva monto y concepto', () => {
    const state = run(
      base,
      { kind: 'amount', amount: '50000' },
      { kind: 'concept', concept: 'Pago', remembered: null },
      { kind: 'type', type: 'income', refs: { source: null, destination: ahorros } },
    );
    expect(state).toMatchObject({
      type: 'income',
      amount: '50000',
      concept: 'Pago',
      source: null,
      destination: ahorros,
    });
  });

  it('cambiar a un tipo sin nada recordado conserva el origen y limpia el destino', () => {
    const state = run(
      { ...base, destination: ahorros },
      { kind: 'type', type: 'transfer', refs: null },
    );
    expect(state.source).toEqual(nequi);
    expect(state.destination).toBeNull();
  });

  it('volver a tocar el tipo activo no pisa el medio elegido a mano', () => {
    const state = run(
      base,
      { kind: 'source', ref: tc },
      { kind: 'type', type: 'expense', refs: { source: nequi, destination: null } },
    );
    expect(state.source).toEqual(tc);
  });

  it('un concepto conocido llena la categoría', () => {
    const state = run(base, { kind: 'concept', concept: 'café', remembered: cafeFill });
    expect(state.categoryId).toBe('cat-comidas');
    expect(state.concept).toBe('café'); // lo escrito se respeta tal cual
    expect(state.amount).toBe(''); // escribir NO llena el monto: eso lo hace tocar un frecuente
    expect(state.source).toEqual(nequi);
  });

  it('si el dueño ya eligió la categoría a mano, el concepto no la pisa', () => {
    const state = run(
      base,
      { kind: 'category', categoryId: 'cat-otros' },
      { kind: 'concept', concept: 'Café', remembered: cafeFill },
    );
    expect(state.categoryId).toBe('cat-otros');
    expect(state.categoryTouched).toBe(true);
  });

  it('un concepto conocido con su categoría archivada no borra la elegida', () => {
    const state = run(
      { ...base, categoryId: 'cat-otros' },
      { kind: 'concept', concept: 'Café', remembered: { ...cafeFill, categoryId: null } },
    );
    expect(state.categoryId).toBe('cat-otros');
  });

  it('pasar por un concepto conocido camino a otro no deja pegada su categoría', () => {
    // "Gas" (Servicios) es conocido; "Gasolina" no: al seguir escribiendo, la categoría se quita.
    const gasFill: QuickEntryFill = { ...cafeFill, concept: 'Gas', categoryId: 'cat-servicios' };
    const state = run(
      { ...base, amount: '80000' },
      { kind: 'concept', concept: 'Gas', remembered: gasFill },
      { kind: 'concept', concept: 'Gaso', remembered: null },
      { kind: 'concept', concept: 'Gasolina', remembered: null },
    );
    expect(state.categoryId).toBeNull();
    expect(quickEntryBlocker(state)).toBe('category');
  });

  it('pasar de un concepto conocido a otro conocido cambia a la categoría del nuevo', () => {
    const gasFill: QuickEntryFill = { ...cafeFill, concept: 'Gas', categoryId: 'cat-servicios' };
    const gasolinaFill: QuickEntryFill = {
      ...gasFill,
      concept: 'Gasolina',
      categoryId: 'cat-transporte',
    };
    const state = run(
      base,
      { kind: 'concept', concept: 'Gas', remembered: gasFill },
      { kind: 'concept', concept: 'Gasolina', remembered: gasolinaFill },
    );
    expect(state.categoryId).toBe('cat-transporte');
  });

  it('la categoría elegida a mano se conserva aunque el concepto deje de ser conocido', () => {
    const state = run(
      base,
      { kind: 'concept', concept: 'Café', remembered: cafeFill },
      { kind: 'category', categoryId: 'cat-otros' },
      { kind: 'concept', concept: 'Cafetera', remembered: null },
    );
    expect(state.categoryId).toBe('cat-otros');
  });

  it('retocar el concepto de un frecuente elegido de la lista conserva su categoría', () => {
    const state = run(
      base,
      { kind: 'pick', fill: cafeFill },
      { kind: 'concept', concept: 'Café con Ana', remembered: null },
    );
    expect(state.categoryId).toBe('cat-comidas');
  });

  it('tocar un frecuente llena todo pero no guarda: el monto queda para corregir', () => {
    const state = run(base, { kind: 'pick', fill: cafeFill });
    expect(state).toMatchObject({
      concept: 'Café',
      categoryId: 'cat-comidas',
      categoryTouched: false,
      source: tc,
      amount: '9500',
    });
  });

  it('tras tocar un frecuente el antojo vuelve a sugerirse solo (no queda marcado a mano)', () => {
    // Si quedara marcado, tocar "Café" (antojo) y cambiar el concepto a "Zapatos" lo guardaría como antojo.
    const state = run(base, { kind: 'antojo', value: true }, { kind: 'pick', fill: cafeFill });
    expect(state.antojoChoice).toBeNull();
    const zapatos = run(
      { ...state, amount: '180000' },
      { kind: 'concept', concept: 'Zapatos', remembered: null },
    );
    expect(effectiveAntojo(zapatos, null, 15_000)).toBe(false);
  });

  it('un frecuente con la categoría archivada no borra la elegida a mano', () => {
    const state = run(
      base,
      { kind: 'category', categoryId: 'cat-otros' },
      { kind: 'pick', fill: { ...cafeFill, categoryId: null } },
    );
    expect(state.categoryId).toBe('cat-otros');
    expect(state.categoryTouched).toBe(true);
  });

  it('un frecuente sin monto en pesos o sin medio válido conserva lo que había', () => {
    const state = run(
      { ...base, amount: '7000' },
      { kind: 'pick', fill: { ...cafeFill, amount: null, source: null } },
    );
    expect(state.amount).toBe('7000');
    expect(state.source).toEqual(nequi);
  });

  it('un recuerdo no pisa el monto que el dueño ya escribió', () => {
    // Orden de la pantalla: monto y luego concepto. Escribir 12.000, luego "caf" y tocar la
    // sugerencia "Café" no debe cambiar el monto por el de la última vez.
    const state = run(
      base,
      { kind: 'amount', amount: '12000' },
      { kind: 'concept', concept: 'caf', remembered: null },
      { kind: 'pick', fill: cafeFill },
    );
    expect(state.amount).toBe('12000');
    expect(state.concept).toBe('Café');
    expect(state.categoryId).toBe('cat-comidas');
  });

  it('elegir medios, fecha y antojo', () => {
    const state = run(
      base,
      { kind: 'source', ref: tc },
      { kind: 'destination', ref: ahorros },
      { kind: 'daysAgo', daysAgo: 2 },
      { kind: 'antojo', value: false },
    );
    expect(state).toMatchObject({
      source: tc,
      destination: ahorros,
      daysAgo: 2,
      antojoChoice: false,
    });
  });

  it('al guardar queda listo para el siguiente: conserva tipo, medios y fecha', () => {
    const filled = run(
      initialQuickEntry({ source: ahorros, destination: null }),
      { kind: 'type', type: 'transfer', refs: { source: ahorros, destination: nequi } },
      { kind: 'amount', amount: '200000' },
      { kind: 'concept', concept: 'Pasar a Nequi', remembered: null },
      { kind: 'daysAgo', daysAgo: 1 },
    );
    expect(quickEntryReducer(filled, { kind: 'saved' })).toEqual({
      type: 'transfer',
      amount: '',
      concept: '',
      categoryId: null,
      categoryTouched: false,
      categoryFromConcept: false,
      source: ahorros,
      destination: nequi,
      antojoChoice: null,
      daysAgo: 1,
    });
  });
});

describe('fillFromMemory', () => {
  const entry: ConceptMemoryEntry = {
    key: 'cafe',
    concept: 'Café',
    count: 5,
    lastMillis: 0,
    categoryId: 'cat-comidas',
    source: tc,
    amount: 9_500,
    hormiga: true,
  };

  it('pasa lo recordado cuando la categoría y el medio siguen disponibles', () => {
    expect(fillFromMemory(entry, ['cat-comidas'], lists.expenseSources)).toEqual(cafeFill);
  });

  it('descarta la categoría archivada y el medio que ya no se ofrece', () => {
    const fill = fillFromMemory(
      { ...entry, source: accountRef('usd') },
      ['cat-otros'],
      lists.expenseSources,
    );
    expect(fill.categoryId).toBeNull();
    expect(fill.source).toBeNull();
  });
});

describe('withUsableRefs', () => {
  it('un medio que el tipo no ofrece cuenta como sin elegir', () => {
    const income = { ...base, type: 'income' as const, source: nequi, destination: tc };
    expect(withUsableRefs(income, lists)).toMatchObject({ source: null, destination: null });
  });

  it('un abono conserva la cuenta de origen y la deuda de destino', () => {
    const debt = { ...base, type: 'debt_payment' as const, destination: loanRef('carro') };
    expect(withUsableRefs(debt, lists)).toMatchObject({
      source: nequi,
      destination: loanRef('carro'),
    });
  });

  it('una cuenta en divisa recordada no se ofrece en Anotar', () => {
    const state = { ...base, source: accountRef('usd') };
    expect(withUsableRefs(state, lists).source).toBeNull();
  });
});

describe('quickEntryBlocker', () => {
  const ready = { ...base, amount: '9500', categoryId: 'cat-comidas' };

  it('un gasto con monto, categoría y medio se puede guardar', () => {
    expect(quickEntryBlocker(ready)).toBeNull();
  });

  it('pide monto mayor que cero', () => {
    expect(quickEntryBlocker({ ...ready, amount: '' })).toBe('amount');
    expect(quickEntryBlocker({ ...ready, amount: '0' })).toBe('amount');
  });

  it('un gasto pide categoría y medio', () => {
    expect(quickEntryBlocker({ ...ready, categoryId: null })).toBe('category');
    expect(quickEntryBlocker({ ...ready, source: null })).toBe('source');
  });

  it('un ingreso solo pide a qué cuenta llega', () => {
    const income = { ...ready, type: 'income' as const, categoryId: null, source: null };
    expect(quickEntryBlocker({ ...income, destination: null })).toBe('destination');
    expect(quickEntryBlocker({ ...income, destination: ahorros })).toBeNull();
  });

  it('una transferencia pide dos cuentas distintas', () => {
    const transfer = { ...ready, type: 'transfer' as const, categoryId: null };
    expect(quickEntryBlocker({ ...transfer, destination: null })).toBe('destination');
    expect(quickEntryBlocker({ ...transfer, destination: nequi })).toBe('same_account');
    expect(quickEntryBlocker({ ...transfer, destination: ahorros })).toBeNull();
  });

  it('un abono pide de dónde sale y a qué deuda va', () => {
    const debt = { ...ready, type: 'debt_payment' as const, categoryId: null };
    expect(quickEntryBlocker({ ...debt, source: null, destination: tc })).toBe('source');
    expect(quickEntryBlocker({ ...debt, destination: null })).toBe('destination');
    expect(quickEntryBlocker({ ...debt, destination: tc })).toBeNull();
  });
});

describe('effectiveAntojo', () => {
  const cap = 15_000;

  it('se sugiere solo en un gasto barato de un concepto nuevo', () => {
    expect(effectiveAntojo({ ...base, amount: '6500' }, null, cap)).toBe(true);
    expect(effectiveAntojo({ ...base, amount: '40000' }, null, cap)).toBe(false);
    expect(effectiveAntojo({ ...base, amount: '' }, null, cap)).toBe(false);
  });

  it('lo aprendido del concepto manda sobre el monto', () => {
    expect(effectiveAntojo({ ...base, amount: '6500' }, false, cap)).toBe(false);
    expect(effectiveAntojo({ ...base, amount: '40000' }, true, cap)).toBe(true);
  });

  it('lo que el dueño marcó a mano manda sobre la sugerencia', () => {
    expect(effectiveAntojo({ ...base, amount: '6500', antojoChoice: false }, null, cap)).toBe(
      false,
    );
    expect(effectiveAntojo({ ...base, amount: '40000', antojoChoice: true }, null, cap)).toBe(true);
  });

  it('nunca en otros tipos', () => {
    const income = { ...base, type: 'income' as const, amount: '6500', antojoChoice: true };
    expect(effectiveAntojo(income, true, cap)).toBe(false);
  });
});

describe('buildQuickEntryInput', () => {
  const date = { seconds: 1 } as unknown as Timestamp;

  it('un gasto sin concepto usa el nombre de la categoría', () => {
    const state = { ...base, amount: '9500', categoryId: 'cat-comidas', concept: '   ' };
    expect(buildQuickEntryInput(state, { date, categoryName: 'Comidas', antojo: true })).toEqual({
      type: 'expense',
      amount: 9_500,
      date,
      concept: 'Comidas',
      categoryId: 'cat-comidas',
      source: nequi,
      destination: null,
      hormiga: true,
      note: null,
    });
  });

  it('respeta el concepto escrito (sin espacios de sobra)', () => {
    const state = { ...base, amount: '9500', categoryId: 'cat-comidas', concept: ' Café ' };
    expect(buildQuickEntryInput(state, { date, antojo: false }).concept).toBe('Café');
  });

  it('un ingreso no lleva origen, categoría ni antojo', () => {
    const state = {
      ...base,
      type: 'income' as const,
      amount: '1000000',
      categoryId: 'cat-comidas',
      destination: ahorros,
    };
    expect(buildQuickEntryInput(state, { date, antojo: true })).toMatchObject({
      type: 'income',
      concept: 'Ingreso',
      categoryId: null,
      source: null,
      destination: ahorros,
      hormiga: false,
    });
  });

  it('un abono lleva origen y deuda, sin categoría', () => {
    const state = { ...base, type: 'debt_payment' as const, amount: '350000', destination: tc };
    expect(buildQuickEntryInput(state, { date, antojo: false })).toMatchObject({
      type: 'debt_payment',
      concept: 'Abono',
      categoryId: null,
      source: nequi,
      destination: tc,
    });
  });
});

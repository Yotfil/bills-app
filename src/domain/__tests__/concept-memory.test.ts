import { describe, expect, it } from 'vitest';
import {
  buildConceptMemory,
  conceptSuggestions,
  findConcept,
  frequentConcepts,
  normalizeConcept,
} from '../conceptMemory';
import { HORMIGA_TAG, type TransactionDraft } from '../types';
import { accountRef, cardRef, makeTxn } from './fixtures';

// CLAUDE.md §16.1 — Captura que aprende sin IA: memoria por concepto (categoría, medio, monto y si
// fue antojo la última vez), sugerencias al escribir y frecuentes. La fecha de cada movimiento llega
// como `timeOf`; en los tests la guardamos en un Map.
const times = new Map<TransactionDraft, number>();
const timeOf = (t: TransactionDraft) => times.get(t) ?? 0;
const at = (millis: number, partial: Partial<TransactionDraft> = {}) => {
  const txn = makeTxn(partial);
  times.set(txn, millis);
  return txn;
};

describe('normalizeConcept', () => {
  it('ignora mayúsculas, tildes y espacios de sobra', () => {
    expect(normalizeConcept('  Café   con  PAN ')).toBe('cafe con pan');
    expect(normalizeConcept('Droguería')).toBe('drogueria');
  });
});

describe('buildConceptMemory', () => {
  it('recuerda de la ÚLTIMA vez la categoría, el medio, el monto y si fue antojo', () => {
    const memory = buildConceptMemory(
      [
        at(2, {
          concept: 'Café',
          categoryId: 'cat-comidas',
          source: cardRef('tc'),
          amount: 12_000,
          tags: [HORMIGA_TAG],
        }),
        at(1, {
          concept: 'café',
          categoryId: 'cat-otros',
          source: accountRef('nequi'),
          amount: 9_500,
        }),
      ],
      { timeOf },
    );

    expect(findConcept(memory, 'CAFE')).toEqual({
      key: 'cafe',
      concept: 'Café',
      count: 2,
      lastMillis: 2,
      categoryId: 'cat-comidas',
      source: cardRef('tc'),
      amount: 12_000,
      hormiga: true,
    });
  });

  it('acepta movimientos con más datos para desempatar con la hora en que se anotaron', () => {
    // Dos cafés del mismo día (misma fecha a mediodía): manda la hora de creación.
    const noon = 1_000;
    const txns = [
      { ...makeTxn({ concept: 'Café', amount: 12_000 }), createdMillis: 9 },
      { ...makeTxn({ concept: 'Café', amount: 9_500 }), createdMillis: 7 },
    ];
    const memory = buildConceptMemory(txns, {
      timeOf: (t) => noon + t.createdMillis / 100,
    });
    expect(findConcept(memory, 'café')?.amount).toBe(12_000);
  });

  it('si aun así empatan, gana el que viene después en la lista', () => {
    const memory = buildConceptMemory(
      [
        at(5, { concept: 'Almuerzo', amount: 26_000 }),
        at(5, { concept: 'Almuerzo', amount: 31_000 }),
      ],
      { timeOf },
    );
    expect(findConcept(memory, 'almuerzo')?.amount).toBe(31_000);
  });

  it('solo aprende de gastos anotados a mano (no de fijos, ingresos, transferencias, ajustes ni cuadres)', () => {
    const memory = buildConceptMemory(
      [
        at(1, { concept: 'Luz', fixedMonthlyId: 'fx-1' }),
        at(1, {
          concept: 'Pago cliente',
          type: 'income',
          categoryId: null,
          source: null,
          destination: accountRef('acc-1'),
        }),
        at(1, {
          concept: 'A Nequi',
          type: 'transfer',
          categoryId: null,
          destination: accountRef('acc-2'),
        }),
        at(1, { concept: 'Desfase', type: 'adjustment', adjustmentDirection: 'decrease' }),
        // Lo que crea un cuadre tampoco (PR 11): "Gasto que no anoté" no es un concepto del dueño.
        at(1, { concept: 'Gasto que no anoté', cuadre: 'unrecorded_expense' }),
        at(1, { concept: 'Tienda' }),
      ],
      { timeOf },
    );
    expect([...memory.keys()]).toEqual(['tienda']);
  });

  it('ignora los conceptos automáticos (nombre de categoría o del tipo) y los vacíos', () => {
    const memory = buildConceptMemory(
      [at(1, { concept: 'Comidas' }), at(1, { concept: 'Gasto' }), at(1, { concept: '   ' })],
      { timeOf, ignoredConcepts: ['Comidas', 'Gasto'] },
    );
    expect(memory.size).toBe(0);
  });

  it('reconoce los conceptos automáticos aunque cambien mayúsculas o tildes', () => {
    const memory = buildConceptMemory([at(1, { concept: 'EDUCACION' })], {
      timeOf,
      ignoredConcepts: ['Educación'],
    });
    expect(memory.size).toBe(0);
  });

  it('muestra el concepto con espacios simples', () => {
    const memory = buildConceptMemory([at(1, { concept: '  Café   con  pan ' })], { timeOf });
    expect(findConcept(memory, 'cafe con pan')?.concept).toBe('Café con pan');
  });

  it('un gasto en divisa enseña categoría y medio, pero no el monto', () => {
    const memory = buildConceptMemory(
      [at(1, { concept: 'Netflix', amount: 52_000, foreignCurrency: 'USD', foreignAmount: 13 })],
      { timeOf },
    );
    expect(findConcept(memory, 'netflix')?.amount).toBeNull();
  });
});

describe('conceptSuggestions', () => {
  const memory = buildConceptMemory(
    [
      at(1, { concept: 'Tienda del barrio' }),
      at(2, { concept: 'Tienda del barrio' }),
      at(3, { concept: 'Tienda del barrio' }),
      at(4, { concept: 'Café' }),
      at(5, { concept: 'Café con pan' }),
      at(6, { concept: 'Barrio Italia' }),
      at(7, { concept: 'Pan' }),
    ],
    { timeOf },
  );

  it('sugiere los conceptos que contienen lo escrito: primero los que empiezan así, luego por uso', () => {
    expect(conceptSuggestions(memory, 'barr').map((e) => e.concept)).toEqual([
      'Barrio Italia',
      'Tienda del barrio',
    ]);
  });

  it('no repite el concepto que ya coincide exacto, pero sí sugiere los parecidos', () => {
    expect(conceptSuggestions(memory, 'cafe').map((e) => e.concept)).toEqual(['Café con pan']);
  });

  it('encuentra por palabras sueltas, en cualquier orden', () => {
    expect(conceptSuggestions(memory, 'pan cafe').map((e) => e.concept)).toEqual(['Café con pan']);
  });

  it('limita la cantidad de sugerencias', () => {
    expect(conceptSuggestions(memory, 'a', 2)).toHaveLength(2);
  });

  it('sin texto no sugiere nada', () => {
    expect(conceptSuggestions(memory, '  ')).toEqual([]);
  });
});

describe('frequentConcepts', () => {
  const memory = buildConceptMemory(
    [
      at(10, { concept: 'Café' }),
      at(11, { concept: 'Café' }),
      at(12, { concept: 'Café' }),
      at(20, { concept: 'Almuerzo' }),
      at(21, { concept: 'Almuerzo' }),
      at(30, { concept: 'Gasolina' }),
      at(31, { concept: 'Gasolina' }),
      at(5, { concept: 'Viejo' }),
      at(6, { concept: 'Viejo' }),
      at(40, { concept: 'Una vez' }),
      at(1, { concept: 'Quinto' }),
      at(2, { concept: 'Quinto' }),
    ],
    { timeOf },
  );

  it('los más repetidos primero; si empatan, el usado más recientemente', () => {
    expect(frequentConcepts(memory).map((e) => e.concept)).toEqual([
      'Café',
      'Gasolina',
      'Almuerzo',
      'Viejo',
    ]);
  });

  it('un concepto usado una sola vez no es frecuente', () => {
    expect(frequentConcepts(memory, { limit: 10 }).map((e) => e.concept)).not.toContain('Una vez');
  });

  it('descarta los que no se usan desde hace tiempo', () => {
    expect(frequentConcepts(memory, { sinceMillis: 10 }).map((e) => e.concept)).not.toContain(
      'Viejo',
    );
  });

  it('muestra 4 por defecto y respeta el límite pedido', () => {
    expect(frequentConcepts(memory).map((e) => e.concept)).not.toContain('Quinto');
    expect(frequentConcepts(memory, { limit: 2 })).toHaveLength(2);
  });
});

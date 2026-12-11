import { describe, expect, it } from 'vitest';
import { rankCategoriesByUse } from '../categoryRanking';
import { accountRef, makeTxn } from './fixtures';

// CLAUDE.md §16.1 — Categorías ordenadas por frecuencia: las que más usas, primero.
const cat = (id: string, sortOrder: number, name = id) => ({ id, sortOrder, name });

describe('rankCategoriesByUse', () => {
  const categories = [cat('mercado', 1), cat('comidas', 0), cat('otros', 2), cat('ocio', 3)];

  it('ordena por cantidad de gastos anotados en cada categoría', () => {
    const txns = [
      makeTxn({ categoryId: 'otros' }),
      makeTxn({ categoryId: 'otros' }),
      makeTxn({ categoryId: 'ocio' }),
    ];
    expect(rankCategoriesByUse(categories, txns).map((c) => c.id)).toEqual([
      'otros',
      'ocio',
      'comidas',
      'mercado',
    ]);
  });

  it('sin uso, respeta el orden configurado (sortOrder) y luego el nombre', () => {
    const tied = [cat('b', 0, 'Bebidas'), cat('a', 0, 'Aseo'), cat('z', -1, 'Zapatos')];
    expect(rankCategoriesByUse(tied, []).map((c) => c.id)).toEqual(['z', 'a', 'b']);
  });

  it('no cuenta pagos de fijos ni movimientos que no son gasto', () => {
    // Ocio va primero en el orden configurado: solo gana "otros" si de verdad se ignoran los demás.
    const ordered = [cat('ocio', 0), cat('otros', 1)];
    const txns = [
      makeTxn({ categoryId: 'ocio', fixedMonthlyId: 'fx-1' }),
      makeTxn({ categoryId: 'ocio', fixedMonthlyId: 'fx-2' }),
      makeTxn({
        type: 'income',
        categoryId: 'ocio',
        source: null,
        destination: accountRef('acc-1'),
      }),
      makeTxn({ categoryId: 'otros' }),
    ];
    expect(rankCategoriesByUse(ordered, txns).map((c) => c.id)).toEqual(['otros', 'ocio']);
  });

  it('no modifica la lista recibida', () => {
    const original = [...categories];
    rankCategoriesByUse(categories, [makeTxn({ categoryId: 'ocio' })]);
    expect(categories).toEqual(original);
  });

  it('los gastos de un cuadre no suben su categoría (PR 11)', () => {
    const txns = [
      makeTxn({ categoryId: 'ocio' }),
      makeTxn({ categoryId: 'otros', cuadre: 'unrecorded_expense' }),
      makeTxn({ categoryId: 'otros', cuadre: 'unrecorded_expense' }),
    ];
    expect(rankCategoriesByUse(categories, txns)[0]!.id).toBe('ocio');
  });
});

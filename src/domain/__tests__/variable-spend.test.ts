import { describe, expect, it } from 'vitest';
import { isVariableSpend, spendKind } from '../variableSpend';
import { accountRef, loanRef, makeTxn } from './fixtures';

// Etapa 3, T7 y D19: el gasto variable es el que no paga un fijo. Es lo único que consume un presupuesto.
const BANK = 'system-bank-costs';
const ADJUST = 'system-adjustment';
const EXCLUDED: ReadonlySet<string> = new Set([BANK, ADJUST]);
const ctx = { excluded: EXCLUDED, bankCostCategoryIds: new Set([BANK]) };

describe('isVariableSpend', () => {
  it('un gasto anotado a mano es variable', () => {
    expect(isVariableSpend(makeTxn({ categoryId: 'mercado' }), EXCLUDED)).toBe(true);
  });

  it('el pago de un fijo no es variable, tampoco el que se enlazó con "Ya lo anoté"', () => {
    expect(isVariableSpend(makeTxn({ fixedMonthlyId: 'fx-1' }), EXCLUDED)).toBe(false);
    expect(
      isVariableSpend(makeTxn({ fixedMonthlyId: 'fx-1', fixedLinkedByOwner: true }), EXCLUDED),
    ).toBe(false);
  });

  it('el pago de un fijo que la migración pasó a presupuesto sí es variable (D23)', () => {
    // El campo aún no está en el tipo `Transaction` (llega con la migración, PR 7): la función lo acepta
    // como opcional.
    const migrated = { ...makeTxn({ fixedMonthlyId: 'fx-1' }), budgetMigrated: true };
    expect(isVariableSpend(migrated, EXCLUDED)).toBe(true);
  });

  it('un "gasto que no anoté" de Cuadrar es variable', () => {
    expect(isVariableSpend(makeTxn({ cuadre: 'unrecorded_expense' }), EXCLUDED)).toBe(true);
  });

  it('los costos del banco, los ingresos, las transferencias y los abonos no son variable', () => {
    expect(isVariableSpend(makeTxn({ categoryId: BANK }), EXCLUDED)).toBe(false);
    expect(
      isVariableSpend(
        makeTxn({ type: 'income', source: null, destination: accountRef('a') }),
        EXCLUDED,
      ),
    ).toBe(false);
    expect(isVariableSpend(makeTxn({ type: 'transfer', categoryId: null }), EXCLUDED)).toBe(false);
    expect(
      isVariableSpend(
        makeTxn({ type: 'debt_payment', categoryId: null, destination: loanRef('l') }),
        EXCLUDED,
      ),
    ).toBe(false);
  });
});

describe('spendKind', () => {
  it('clasifica gasto variable, fijo, deuda y costos del banco', () => {
    expect(spendKind(makeTxn(), ctx)).toBe('variable');
    expect(spendKind(makeTxn({ fixedMonthlyId: 'fx-1' }), ctx)).toBe('fixed');
    expect(
      spendKind(
        makeTxn({ type: 'debt_payment', categoryId: null, destination: loanRef('l') }),
        ctx,
      ),
    ).toBe('debt');
    expect(spendKind(makeTxn({ categoryId: BANK }), ctx)).toBe('bank_cost');
    // Un costo del banco que atrapó un cuadre sobre un crédito sale del crédito, y sigue siendo costo.
    expect(
      spendKind(makeTxn({ categoryId: BANK, source: loanRef('l'), cuadre: 'bank_cost' }), ctx),
    ).toBe('bank_cost');
  });

  it('lo que no es salida de plata no se clasifica', () => {
    expect(spendKind(makeTxn({ type: 'income', source: null }), ctx)).toBeNull();
    expect(spendKind(makeTxn({ type: 'transfer', categoryId: null }), ctx)).toBeNull();
    expect(
      spendKind(
        makeTxn({ type: 'adjustment', categoryId: ADJUST, adjustmentDirection: 'decrease' }),
        ctx,
      ),
    ).toBeNull();
  });

  it('un gasto en otra categoría fuera de los reportes no se clasifica', () => {
    expect(spendKind(makeTxn({ categoryId: ADJUST }), ctx)).toBeNull();
  });
});

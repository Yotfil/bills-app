import { describe, it, expect } from 'vitest';
import { buildAccountCreateInput } from './accountRepository';
import { buildCardCreateInput } from './cardRepository';
import { buildFixedTemplateCreateInput } from './fixedTemplateRepository';
import { buildBudgetCreateInput } from './budgetRepository';
import { buildLoanCreateInput } from './loanRepository';
import {
  ADJUSTMENT_CATEGORY_NAME,
  BANK_COSTS_CATEGORY_NAME,
  missingSystemCategories,
} from './categoryRepository';

// Los repositorios arman el documento a crear con defaults sensatos (parte pura, testeable).

describe('buildAccountCreateInput', () => {
  it('el saldo arranca igual a la semilla (initialBalance)', () => {
    const input = buildAccountCreateInput({
      name: '  Bancolombia ',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    expect(input.cachedBalance).toBe(1_000_000);
    expect(input.initialBalance).toBe(1_000_000);
    expect(input.name).toBe('Bancolombia'); // recorta espacios
    expect(input.archived).toBe(false);
    expect(input.archivedAt).toBeNull();
  });

  it('una cuenta en divisa guarda su monto inicial como semilla en divisa (Recalcular, §9.3)', () => {
    const input = buildAccountCreateInput({
      name: 'Global66',
      type: 'savings',
      initialBalance: 400_000,
      foreignCurrency: 'USD',
      foreignAmount: 100.5,
    });
    expect(input.foreignAmount).toBe(100.5);
    expect(input.initialForeignAmount).toBe(100.5);
  });

  it('una cuenta en pesos no lleva semilla en divisa', () => {
    const input = buildAccountCreateInput({ name: 'Efectivo', type: 'cash', initialBalance: 0 });
    expect(input.initialForeignAmount).toBeNull();
  });
});

describe('buildCardCreateInput', () => {
  it('la deuda arranca en la semilla y guarda el cupo', () => {
    const input = buildCardCreateInput({
      name: 'TC',
      creditLimit: 2_000_000,
      initialDebt: 350_000,
    });
    expect(input.creditLimit).toBe(2_000_000);
    expect(input.cachedDebt).toBe(350_000);
    expect(input.initialDebt).toBe(350_000); // semilla persistida para el recálculo (§9.3)
    expect(input.initialForeignDebts).toEqual({}); // nace sin deudas en divisa
    expect(input.archived).toBe(false);
  });
});

describe('buildFixedTemplateCreateInput', () => {
  it('nace activa y sin archivar, con sus snapshots', () => {
    const input = buildFixedTemplateCreateInput({
      name: '  Luz ',
      budgetedAmount: 230_000,
      categoryId: 'cat-servicios',
      defaultPaymentMethod: { kind: 'account', id: 'acc-1' },
      payKind: 'expense',
      debtTargetId: null,
    });
    expect(input.name).toBe('Luz');
    expect(input.active).toBe(true);
    expect(input.archived).toBe(false);
    expect(input.payKind).toBe('expense');
  });
});

describe('buildBudgetCreateInput', () => {
  it('nace activo y sin archivar, con su categoría y tope', () => {
    const input = buildBudgetCreateInput({ categoryId: 'cat-ocio', monthlyLimit: 400_000 });
    expect(input.categoryId).toBe('cat-ocio');
    expect(input.monthlyLimit).toBe(400_000);
    expect(input.active).toBe(true);
    expect(input.archived).toBe(false);
  });
});

describe('buildLoanCreateInput', () => {
  it('el saldo arranca en la semilla; la tasa por defecto es null', () => {
    const input = buildLoanCreateInput({
      name: 'Crédito carro',
      originalAmount: 50_000_000,
      currentBalance: 30_000_000,
      monthlyPayment: 2_700_000,
    });
    expect(input.cachedBalance).toBe(30_000_000);
    expect(input.seedBalance).toBe(30_000_000); // semilla persistida para el recálculo (§9.3)
    expect(input.originalAmount).toBe(50_000_000);
    expect(input.annualRate).toBeNull();
    expect(input.archived).toBe(false);
  });

  it('guarda el seguro mensual (D1); sin él, queda en 0', () => {
    const base = {
      name: 'AV Villas',
      originalAmount: 30_000_000,
      currentBalance: 20_000_000,
      monthlyPayment: 1_400_000,
    };
    expect(buildLoanCreateInput({ ...base, monthlyInsurance: 30_000 }).monthlyInsurance).toBe(
      30_000,
    );
    expect(buildLoanCreateInput(base).monthlyInsurance).toBe(0);
  });
});

// Etapa 2, PR 10 (D6): las categorías de sistema se aseguran aunque el usuario ya tenga categorías.
describe('missingSystemCategories', () => {
  it('a quien no tiene ninguna le faltan las dos, con id fijo y fuera de los reportes', () => {
    const missing = missingSystemCategories([]);
    expect(missing.map((m) => m.id)).toEqual(['system-adjustment', 'system-bank-costs']);
    for (const { data } of missing) {
      expect(data.isSystem).toBe(true);
      expect(data.includeInSpendReports).toBe(false);
      expect(data.archived).toBe(false);
    }
    expect(missing[1]!.data.name).toBe(BANK_COSTS_CATEGORY_NAME);
  });

  it('a quien ya tiene el Ajuste (sembrado antes) solo le falta "Costos del banco"', () => {
    const missing = missingSystemCategories([
      { name: 'Comidas', isSystem: false },
      { name: ADJUSTMENT_CATEGORY_NAME, isSystem: true },
    ]);
    expect(missing.map((m) => m.data.name)).toEqual([BANK_COSTS_CATEGORY_NAME]);
  });

  it('una categoría del usuario con el mismo nombre no cuenta como la de sistema', () => {
    const missing = missingSystemCategories([
      { name: ADJUSTMENT_CATEGORY_NAME, isSystem: true },
      { name: BANK_COSTS_CATEGORY_NAME, isSystem: false },
    ]);
    expect(missing.map((m) => m.data.name)).toEqual([BANK_COSTS_CATEGORY_NAME]);
  });

  it('con las dos ya creadas no falta nada', () => {
    expect(
      missingSystemCategories([
        { name: ADJUSTMENT_CATEGORY_NAME, isSystem: true },
        { name: BANK_COSTS_CATEGORY_NAME, isSystem: true },
      ]),
    ).toEqual([]);
  });
});

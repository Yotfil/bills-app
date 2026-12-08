import { describe, it, expect } from 'vitest';
import { estimatePayoffMonths } from '../loanProjection';
import { loanProgress } from '../derived';
import { makeLoan } from './fixtures';

// CLAUDE.md §5.6 — Progreso de amortización y fecha estimada de pago.

describe('loanProgress', () => {
  it('= 1 − saldo/original, acotado a [0,1]', () => {
    expect(
      loanProgress(makeLoan({ originalAmount: 10_000_000, cachedBalance: 2_500_000 })),
    ).toBeCloseTo(0.75, 5);
    expect(loanProgress(makeLoan({ originalAmount: 10_000_000, cachedBalance: 0 }))).toBe(1);
  });
});

describe('estimatePayoffMonths', () => {
  it('sin tasa: aproximación = ceil(saldo / cuota)', () => {
    const loan = makeLoan({ cachedBalance: 2_700_000, monthlyPayment: 900_000, annualRate: null });
    expect(estimatePayoffMonths(loan)).toBe(3);
  });

  it('saldo en cero → 0 meses', () => {
    expect(estimatePayoffMonths(makeLoan({ cachedBalance: 0 }))).toBe(0);
  });

  it('cuota <= 0 → null (no se puede proyectar)', () => {
    expect(
      estimatePayoffMonths(makeLoan({ cachedBalance: 1_000_000, monthlyPayment: 0 })),
    ).toBeNull();
  });

  it('con tasa: usa amortización (más meses que la aproximación lineal)', () => {
    const loan = makeLoan({ cachedBalance: 1_000_000, monthlyPayment: 100_000, annualRate: 0.24 });
    const months = estimatePayoffMonths(loan);
    expect(months).not.toBeNull();
    expect(months!).toBeGreaterThan(10); // lineal daría 10; con interés, más
  });

  it('cuota que no cubre el interés → null', () => {
    const loan = makeLoan({ cachedBalance: 10_000_000, monthlyPayment: 50_000, annualRate: 0.24 });
    expect(estimatePayoffMonths(loan)).toBeNull();
  });

  // Etapa 2, PR 9 (D1): el seguro sale de la cuota pero no baja el saldo, así que no amortiza.
  describe('con seguro mensual', () => {
    it('sin tasa: solo la cuota sin el seguro amortiza', () => {
      const loan = makeLoan({
        cachedBalance: 10_000_000,
        monthlyPayment: 500_000,
        monthlyInsurance: 100_000,
        annualRate: null,
      });
      expect(estimatePayoffMonths(loan)).toBe(25); // 10.000.000 / 400.000 (sin seguro serían 20)
    });

    it('con tasa: la amortización usa la cuota sin el seguro', () => {
      const withInsurance = makeLoan({
        cachedBalance: 10_000_000,
        monthlyPayment: 500_000,
        monthlyInsurance: 100_000,
        annualRate: 0.24,
      });
      const sameNetPayment = makeLoan({
        cachedBalance: 10_000_000,
        monthlyPayment: 400_000,
        annualRate: 0.24,
      });
      expect(estimatePayoffMonths(withInsurance)).toBe(estimatePayoffMonths(sameNetPayment));
      expect(estimatePayoffMonths(withInsurance)!).toBeGreaterThan(
        estimatePayoffMonths(makeLoan({ ...withInsurance, monthlyInsurance: 0 }))!,
      );
    });

    it('un seguro que se come toda la cuota → null (no se salda)', () => {
      const loan = makeLoan({
        cachedBalance: 1_000_000,
        monthlyPayment: 100_000,
        monthlyInsurance: 100_000,
      });
      expect(estimatePayoffMonths(loan)).toBeNull();
    });
  });
});

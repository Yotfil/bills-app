import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SpendingLeftCard } from './SpendingLeftCard';
import { formatCop } from '../../../lib/currency';
import type { SpendingLeft } from '../../../domain/spendingPlan';

// "Te queda para gastar este mes" en Anotar (CLAUDE.md §16.1). El cálculo lo prueba el dominio.
const plan = (partial: Partial<SpendingLeft> = {}): SpendingLeft => ({
  planned: 1_000_000,
  spent: 400_000,
  left: 600_000,
  daysLeft: 20,
  perDay: 30_000,
  hasPlan: true,
  ...partial,
});
// El formato de pesos trae un espacio no separable; el texto del DOM se compara normalizado.
const cop = (amount: number) => formatCop(amount).replace(/\s/g, ' ');

function renderCard(spending: SpendingLeft) {
  render(
    <MemoryRouter>
      <SpendingLeftCard spending={spending} />
    </MemoryRouter>,
  );
}

describe('SpendingLeftCard', () => {
  it('muestra lo que queda, el ritmo por día y los días que faltan', () => {
    renderCard(plan());
    expect(screen.getByText('Te queda para gastar este mes')).toBeInTheDocument();
    expect(screen.getByText(cop(600_000))).toBeInTheDocument();
    expect(screen.getByText(cop(30_000))).toBeInTheDocument();
    expect(screen.getByText('por día · 20 días')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
  });

  it('el último día dice "1 día"', () => {
    renderCard(plan({ daysLeft: 1 }));
    expect(screen.getByText('por día · 1 día')).toBeInTheDocument();
  });

  it('si ya se pasó, lo que queda sale en rojo y la barra llena', () => {
    renderCard(plan({ spent: 1_200_000, left: -200_000, perDay: 0 }));
    expect(screen.getByText(cop(-200_000))).toHaveClass('text-red-600');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  });

  it('lleva al Resumen', () => {
    renderCard(plan());
    expect(screen.getByRole('link')).toHaveAttribute('href', '/resumen');
  });

  it('sin presupuestos invita a definir los topes del mes', () => {
    renderCard(plan({ planned: 0, spent: 0, left: 0, perDay: 0, hasPlan: false }));
    expect(screen.getByRole('link', { name: /Define tus topes del mes/ })).toHaveAttribute(
      'href',
      '/mas/fijos?tab=presupuestos',
    );
    expect(screen.queryByText('Te queda para gastar este mes')).not.toBeInTheDocument();
  });
});

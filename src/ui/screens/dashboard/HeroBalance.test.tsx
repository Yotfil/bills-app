import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { HeroBalance } from './HeroBalance';
import type { DisponibleSummary } from '../../../domain/disponible';

// Número-héroe sin "Destinado" (Etapa 3, D16 y D31): dice de dónde sale ("En cuentas $X − fijos del mes
// sin pagar $Y") y, si es negativo, lo muestra sin rojo y con cuánto falta para cubrir los fijos.

function summary(partial: Partial<DisponibleSummary>): DisponibleSummary {
  return {
    inAccounts: 1_000_000,
    committed: 100_000,
    total: 900_000,
    shortfall: 0,
    fixedsGenerated: true,
    ...partial,
  };
}

describe('HeroBalance', () => {
  it('muestra el disponible y de dónde sale: en cuentas menos los fijos del mes sin pagar', () => {
    render(
      <HeroBalance
        disponible={summary({})}
        total={5_000_000}
        missingFixedsMonth={null}
        loading={false}
      />,
    );
    expect(screen.getByText(/900\.000/)).toBeInTheDocument();
    expect(screen.getByText(/En cuentas/)).toHaveTextContent(
      /En cuentas \$\s1\.000\.000 − fijos del mes sin pagar \$\s100\.000/,
    );
    expect(screen.queryByText(/Te faltan/)).not.toBeInTheDocument();
  });

  it('negativo: el número va sin rojo y dice cuánto falta para cubrir los fijos (D31)', () => {
    render(
      <HeroBalance
        disponible={summary({
          inAccounts: 1_000_000,
          committed: 1_650_000,
          total: -650_000,
          shortfall: 650_000,
        })}
        total={1_000_000}
        missingFixedsMonth={null}
        loading={false}
      />,
    );
    const amount = screen.getByText(/-\s?\$\s650\.000|\$\s-650\.000/);
    expect(amount.className).not.toMatch(/red/);
    expect(screen.getByText(/Te faltan/)).toHaveTextContent(
      /Te faltan \$\s650\.000 para cubrir los fijos del mes/,
    );
  });

  it('si el mes en curso no tiene sus fijos generados, lo dice en vez del desglose (D31)', () => {
    render(
      <HeroBalance
        disponible={summary({ committed: 0, total: 1_000_000, fixedsGenerated: false })}
        total={1_000_000}
        missingFixedsMonth="2027-01"
        loading={false}
      />,
    );
    expect(screen.getByText('Aún no se generan los fijos de enero')).toBeInTheDocument();
    expect(screen.queryByText(/En cuentas/)).not.toBeInTheDocument();
  });

  it('al ocultar el disponible también se ocultan los montos del desglose y lo que falta', () => {
    render(
      <HeroBalance
        disponible={summary({ committed: 1_650_000, total: -650_000, shortfall: 650_000 })}
        total={1_000_000}
        missingFixedsMonth={null}
        loading={false}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar disponible real' }));
    expect(screen.queryByText(/650\.000/)).not.toBeInTheDocument();
    expect(screen.queryByText(/1\.650\.000/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Te faltan/)).not.toBeInTheDocument();
  });

  it('mientras cargan los datos no muestra el desglose ni lo que falta: aún no dirían la verdad', () => {
    render(
      <HeroBalance
        disponible={summary({ committed: 1_650_000, total: -650_000, shortfall: 650_000 })}
        total={1_000_000}
        missingFixedsMonth={null}
        loading
      />,
    );
    expect(screen.queryByText(/En cuentas/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Te faltan/)).not.toBeInTheDocument();
  });
});

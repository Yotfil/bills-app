import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DisponibleRealBar } from './DisponibleRealBar';
import { useSessionStore } from '../../store/sessionStore';

// Barra compacta del disponible real (Fijos y Registro) con la regla nueva (Etapa 3, D16, D17 y D31):
// las cuentas de uso en pesos menos los fijos del mes sin pagar que salen de ellas.
vi.mock('../../data/accountRepository', () => ({
  subscribeAccounts: (_uid: string, cb: (i: unknown[]) => void) => {
    cb([
      { id: 'nequi', cachedBalance: 500_000, archived: false },
      // En dólares: no suma (D17).
      {
        id: 'global66',
        cachedBalance: 4_000_000,
        archived: false,
        foreignCurrency: 'USD',
        foreignAmount: 1_000,
      },
    ]);
    return () => {};
  },
}));
vi.mock('../../data/fixedMonthlyRepository', () => ({
  subscribeFixedMonthly: (_uid: string, month: string, cb: (i: unknown[]) => void) => {
    cb([
      {
        id: 'arriendo',
        month,
        budgetedAmount: 650_000,
        status: 'pending',
        paymentMethod: { kind: 'account', id: 'nequi' },
      },
    ]);
    return () => {};
  },
}));
vi.mock('../../data/fixedTemplateRepository', () => ({
  subscribeFixedTemplates: (_uid: string, cb: (i: unknown[]) => void) => {
    cb([]);
    return () => {};
  },
}));

beforeEach(() => {
  useSessionStore.setState({
    user: { uid: 'u1', email: 'a@b.co', displayName: null },
    status: 'authenticated',
  });
});

describe('DisponibleRealBar', () => {
  it('descuenta los fijos del mes sin pagar y, si queda negativo, no lo pinta rojo (D31)', () => {
    render(
      <MemoryRouter>
        <DisponibleRealBar />
      </MemoryRouter>,
    );
    // 500.000 en Nequi − 650.000 de arriendo sin pagar = −150.000; los dólares no suman.
    const amount = screen.getByText(/150\.000/);
    expect(amount).toHaveTextContent('-');
    expect(amount.className).not.toMatch(/red/);
  });
});

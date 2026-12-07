import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FixedTemplateForm } from './FixedTemplateForm';
import { useSessionStore } from '../../../store/sessionStore';
import { accountRef, makeAccount, makeTemplate } from '../../../domain/__tests__/fixtures';
import type { Category } from '../../../domain/types';

// Causa B del plan de la Etapa 2: la plantilla de fijos dejaba elegir una cuenta en dólares como medio
// por defecto. El auto-pago y "Pagar cuota" la usaban y el pago (en pesos) no bajaba el saldo visible.
const data = vi.hoisted(() => ({
  createFixedTemplate: vi.fn(),
  updateFixedTemplate: vi.fn(),
  syncMonthlyToTemplate: vi.fn(),
  syncCuotaFromTemplate: vi.fn(),
}));
vi.mock('../../../data/fixedTemplateRepository', () => ({
  createFixedTemplate: data.createFixedTemplate,
  updateFixedTemplate: data.updateFixedTemplate,
}));
vi.mock('../../../data/fixedMonthlyRepository', () => ({
  syncMonthlyToTemplate: data.syncMonthlyToTemplate,
}));
vi.mock('../../../data/cuotaService', () => ({
  syncCuotaFromTemplate: data.syncCuotaFromTemplate,
}));

const pesos = makeAccount({ id: 'cop-1', name: 'Bancolombia' });
const dolares = makeAccount({
  id: 'usd-1',
  name: 'Global66',
  foreignCurrency: 'USD',
  foreignAmount: 100,
});
const servicios = { id: 'cat-servicios', name: 'Servicios', archived: false, isSystem: false };

function renderForm(template = makeTemplate({ defaultPaymentMethod: accountRef('cop-1') })) {
  render(
    <FixedTemplateForm
      open
      template={template}
      accounts={[pesos, dolares]}
      cards={[]}
      loans={[]}
      categories={[servicios as Category]}
      budgets={[]}
      onClose={vi.fn()}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useSessionStore.setState({
    user: { uid: 'u1', email: 'a@b.co', displayName: null },
  } as Partial<ReturnType<typeof useSessionStore.getState>>);
});

describe('FixedTemplateForm — propagar al mes', () => {
  it('editar solo el nombre no pisa el medio de pago elegido para este mes', async () => {
    data.updateFixedTemplate.mockResolvedValue(undefined);
    data.syncMonthlyToTemplate.mockResolvedValue(1);
    renderForm();
    fireEvent.change(screen.getByPlaceholderText('Concepto (p.ej. Arriendo)'), {
      target: { value: 'Arriendo apto' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await vi.waitFor(() => expect(data.syncMonthlyToTemplate).toHaveBeenCalled());
    const snapshot = data.syncMonthlyToTemplate.mock.calls[0]![3];
    expect(snapshot.name).toBe('Arriendo apto');
    expect(snapshot).not.toHaveProperty('paymentMethod');
  });

  it('cambiar el medio por defecto sí lo lleva al fijo de este mes', async () => {
    data.updateFixedTemplate.mockResolvedValue(undefined);
    data.syncMonthlyToTemplate.mockResolvedValue(1);
    const otra = makeAccount({ id: 'cop-2', name: 'Nequi' });
    render(
      <FixedTemplateForm
        open
        template={makeTemplate({ defaultPaymentMethod: accountRef('cop-1') })}
        accounts={[pesos, otra]}
        cards={[]}
        loans={[]}
        categories={[servicios as Category]}
        budgets={[]}
        onClose={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText('Medio por defecto'), {
      target: { value: 'account:cop-2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await vi.waitFor(() => expect(data.syncMonthlyToTemplate).toHaveBeenCalled());
    expect(data.syncMonthlyToTemplate.mock.calls[0]![3].paymentMethod).toEqual(accountRef('cop-2'));
  });
});

describe('FixedTemplateForm — medio por defecto', () => {
  it('solo ofrece cuentas en pesos', () => {
    renderForm();
    const options = screen.getAllByRole('option').map((o) => o.textContent);
    expect(options).toContain('Bancolombia');
    expect(options).not.toContain('Global66');
  });

  it('un fijo que tenía una cuenta en dólares pide elegir otra y no guarda hasta hacerlo', async () => {
    data.updateFixedTemplate.mockResolvedValue(undefined);
    renderForm(makeTemplate({ defaultPaymentMethod: accountRef('usd-1') }));
    expect(screen.getByText(/Global66 es una cuenta en USD/)).toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(data.updateFixedTemplate).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Medio por defecto'), {
      target: { value: 'account:cop-1' },
    });
    expect(screen.queryByText(/Global66 es una cuenta en USD/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await vi.waitFor(() => expect(data.updateFixedTemplate).toHaveBeenCalled());
    expect(data.updateFixedTemplate.mock.calls[0]![2].defaultPaymentMethod).toEqual(
      accountRef('cop-1'),
    );
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { MesScreen } from './MesScreen';
import { MesFijosView } from './MesFijosView';
import {
  STUB_TS,
  accountRef,
  cardRef,
  makeAccount,
  makeCard,
  makeFixed,
  makeTemplate,
} from '../../../domain/__tests__/fixtures';
import { formatCop } from '../../../lib/currency';
import { useSessionStore } from '../../../store/sessionStore';
import { useToastStore } from '../../../store/toastStore';
import { useFixedSyncStore } from '../../../store/fixedSyncStore';
import type { FixedObligationMonthly } from '../../../domain/types';

// Vista Fijos de Mes (Etapa 3, PR 3; D16 y D21): los fijos del mes agrupados por quién paga y ordenados
// por día, la tarjeta "Fijos del mes" con su nota, el aviso de meses pasados y la hoja de acciones.
type Collection = { items: unknown[]; loading: boolean };
let collections: Record<string, Collection> = {};
let monthly: Record<string, FixedObligationMonthly[]> = {};
let monthlyLoading = false;

const repo = vi.hoisted(() => ({
  markFixedNotApplicable: vi.fn(async () => {}),
  markFixedApplicable: vi.fn(async () => {}),
  deleteFixedMonthly: vi.fn(async () => {}),
  revertFixedPayment: vi.fn(async () => {}),
  generateFixedMonthly: vi.fn(async () => 0),
  payFixed: vi.fn(async () => {}),
}));
vi.mock('../../../data/fixedMonthlyRepository', () => ({
  ...repo,
  addFixedMonthlyFromTemplates: vi.fn(),
  linkFixedToTransaction: vi.fn(),
  updateMonthlyFromTemplate: vi.fn(),
  subscribeUnpaidFixeds: function subscribeUnpaidFixeds() {},
}));
// Cada repositorio expone una función con nombre propio; el `useUserCollection` falso la reconoce por
// ese nombre.
vi.mock('../../../data/accountRepository', () => ({
  subscribeAccounts: function subscribeAccounts() {},
}));
vi.mock('../../../data/cardRepository', () => ({ subscribeCards: function subscribeCards() {} }));
vi.mock('../../../data/loanRepository', () => ({ subscribeLoans: function subscribeLoans() {} }));
vi.mock('../../../data/categoryRepository', () => ({
  subscribeCategories: function subscribeCategories() {},
}));
vi.mock('../../../data/transactionRepository', () => ({
  subscribeTransactions: function subscribeTransactions() {},
}));
vi.mock('../../../data/fixedTemplateRepository', () => ({
  subscribeFixedTemplates: function subscribeFixedTemplates() {},
}));
vi.mock('../../hooks/useUserCollection', () => ({
  useUserCollection: (subscribe: { name: string }) =>
    collections[subscribe.name] ?? { items: [], loading: false },
}));
vi.mock('../../hooks/useFixedMonthly', () => ({
  useFixedMonthly: (month: string) => ({ items: monthly[month] ?? [], loading: monthlyLoading }),
}));
vi.mock('../../hooks/useTodayKey', () => ({ useTodayKey: () => '2026-12-18' }));
vi.mock('../../../data/usageTracker', () => ({ track: vi.fn() }));

const MONTH = '2026-12';
const nequi = makeAccount({ id: 'nequi', name: 'Nequi', cachedBalance: 5_000_000 });
const tc = makeCard({ id: 'tc', name: 'TC Davivienda' });

// `formatCop` separa el símbolo con un espacio duro, y las consultas por texto lo comparan como uno normal.
const cop = (amount: number) => formatCop(amount).replace(/\s/g, ' ');

const fx = (partial: Partial<FixedObligationMonthly>) =>
  makeFixed({ month: MONTH, paymentMethod: accountRef('nequi'), ...partial });

const luz = fx({ id: 'luz', templateId: 'tpl-luz', name: 'Luz', budgetedAmount: 200_000 });
const agua = fx({ id: 'agua', templateId: 'tpl-agua', name: 'Agua', budgetedAmount: 45_000 });
const netflix = fx({
  id: 'netflix',
  templateId: 'tpl-netflix',
  name: 'Netflix',
  budgetedAmount: 50_000,
  autoPayDay: 19,
  paymentMethod: cardRef('tc'),
});
const cursor = fx({
  id: 'cursor',
  templateId: 'tpl-cursor',
  name: 'Cursor',
  budgetedAmount: 250_000,
  autoPayDay: 5,
  paymentMethod: cardRef('tc'),
});
const gas = fx({
  id: 'gas',
  templateId: 'tpl-gas',
  name: 'Gas',
  budgetedAmount: 80_000,
  notApplicable: true,
});
const arriendo = fx({
  id: 'arriendo',
  templateId: 'tpl-arriendo',
  name: 'Arriendo',
  budgetedAmount: 1_650_000,
  status: 'paid',
  paidAmount: 1_600_000,
  transactionId: 'txn-arriendo',
});

const mesTree = () => (
  <MemoryRouter initialEntries={['/mes']}>
    <Routes>
      <Route path="/mes" element={<MesScreen />}>
        <Route index element={<MesFijosView />} />
      </Route>
    </Routes>
  </MemoryRouter>
);
const renderMes = () => render(mesTree());

const group = (name: string) => screen.getByRole('region', { name });
const rowNames = (name: string) =>
  within(group(name))
    .getAllByRole('listitem')
    .map((li) => within(li).getByRole('button').textContent);

beforeEach(() => {
  vi.clearAllMocks();
  collections = {
    subscribeAccounts: { items: [nequi], loading: false },
    subscribeCards: { items: [tc], loading: false },
  };
  monthly = { [MONTH]: [luz, agua, netflix, cursor, gas, arriendo] };
  monthlyLoading = false;
  useSessionStore.setState({ user: { uid: 'uid-1', email: 'a@test.com' } as never });
  useToastStore.setState({ toast: null, error: null });
  useFixedSyncStore.setState({ dismissedMonths: {} });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

describe('Mes › Fijos: grupos', () => {
  it('agrupa por quién paga, con cuántos son y cuánto suman, y ordena por día y nombre', () => {
    renderMes();
    expect(within(group('Los pagas tú')).getByText('Los pagas tú (2)')).toBeInTheDocument();
    expect(within(group('Los pagas tú')).getByText(cop(245_000))).toBeInTheDocument();
    expect(rowNames('Los pagas tú')).toEqual([
      expect.stringContaining('Agua'),
      expect.stringContaining('Luz'),
    ]);

    expect(within(group('Se cobran solos')).getByText('Se cobran solos (2)')).toBeInTheDocument();
    expect(within(group('Se cobran solos')).getByText(cop(300_000))).toBeInTheDocument();
    // Cursor se cobra el 5 y Netflix el 19.
    expect(rowNames('Se cobran solos')).toEqual([
      expect.stringContaining('Cursor'),
      expect.stringContaining('Netflix'),
    ]);

    expect(rowNames('No aplican este mes')).toEqual([expect.stringContaining('Gas')]);
  });

  it('ordena por día antes que por nombre', () => {
    // "Zeta" se cobra el 5 y "Alfa" el 19: por nombre irían al revés.
    monthly[MONTH] = [
      fx({ id: 'alfa', name: 'Alfa', autoPayDay: 19 }),
      fx({ id: 'zeta', name: 'Zeta', autoPayDay: 5 }),
    ];
    renderMes();
    expect(rowNames('Se cobran solos')).toEqual([
      expect.stringContaining('Zeta'),
      expect.stringContaining('Alfa'),
    ]);
  });

  it('un fijo con día de cobro cuyo pago se deshizo ya no se cobra solo: va con los que pagas tú', () => {
    monthly[MONTH] = [
      fx({ id: 'nx', name: 'Netflix', autoPayDay: 5, autoPaidAt: STUB_TS }),
      fx({ id: 'cursor', name: 'Cursor', autoPayDay: 24 }),
    ];
    renderMes();
    const manual = group('Los pagas tú');
    expect(within(manual).getByText('Netflix')).toBeInTheDocument();
    // Ahí no se anuncia un cobro automático que no va a ocurrir.
    expect(within(manual).queryByText(/se cobra solo/)).not.toBeInTheDocument();
    expect(rowNames('Se cobran solos')).toEqual([expect.stringContaining('Cursor')]);
  });

  it('en un mes pasado, lo que quedó sin pagar lo pagas tú aunque tenga día de cobro', () => {
    monthly['2026-11'] = [fx({ id: 'nov-nx', name: 'Netflix', month: '2026-11', autoPayDay: 28 })];
    renderMes();
    fireEvent.click(screen.getByRole('button', { name: 'Mes anterior' }));
    expect(within(group('Los pagas tú')).getByText('Netflix')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Se cobran solos' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Se registran solos/)).not.toBeInTheDocument();
  });

  it('cada fijo muestra su medio de pago, y si es un abono a una deuda', () => {
    monthly[MONTH] = [
      luz,
      fx({ id: 'cuota', name: 'Cuota carro', payKind: 'debt_payment', debtTargetId: 'loan-1' }),
      netflix,
    ];
    renderMes();
    expect(within(group('Los pagas tú')).getByText('Nequi · deuda')).toBeInTheDocument();
    expect(within(group('Los pagas tú')).getByText('Nequi')).toBeInTheDocument();
    expect(
      within(group('Se cobran solos')).getByText('TC Davivienda (TC) · se cobra solo'),
    ).toBeInTheDocument();
  });

  it('los pagados van plegados y se abren con VER', () => {
    renderMes();
    expect(screen.getByText('Pagados (1)')).toBeInTheDocument();
    expect(screen.queryByText('Arriendo')).not.toBeInTheDocument();
    // Plegado, el encabezado ya dice cuánto se ha pagado (lo real, no lo presupuestado).
    expect(within(group('Pagados')).getByText(cop(1_600_000))).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'VER' }));
    // Un pagado muestra lo que de verdad se pagó (§5.3), no lo presupuestado.
    expect(within(group('Pagados')).getByText('Arriendo')).toBeInTheDocument();
    // Encabezado y fila.
    expect(within(group('Pagados')).getAllByText(cop(1_600_000))).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'OCULTAR' }));
    expect(screen.queryByText('Arriendo')).not.toBeInTheDocument();
  });

  it('un fijo que consume de un presupuesto (bolsa) se lista y cuenta como cualquier fijo', () => {
    monthly[MONTH] = [luz, fx({ id: 'mama', name: 'Cuota mamá', consumesBudget: true })];
    renderMes();
    expect(rowNames('Los pagas tú')).toEqual([
      expect.stringContaining('Cuota mamá'),
      expect.stringContaining('Luz'),
    ]);
    expect(within(group('Fijos del mes')).getByText('0 de 2 pagados')).toBeInTheDocument();
  });
});

describe('Mes › Fijos: tarjeta "Fijos del mes"', () => {
  it('cuenta los pagados sobre los que aplican y suma lo que falta por salir', () => {
    renderMes();
    const card = group('Fijos del mes');
    // "No aplica" queda fuera de la cuenta: 1 pagado de 5.
    expect(within(card).getByText('1 de 5 pagados')).toBeInTheDocument();
    // Falta: Luz + Agua + Netflix + Cursor (también los que van con tarjeta).
    expect(within(card).getByText(cop(545_000))).toBeInTheDocument();
  });

  it('si parte va con tarjeta, la nota dice cuánto sale de cuentas y ya está descontado', () => {
    renderMes();
    expect(
      within(group('Fijos del mes')).getByText(
        `De esto, ${cop(245_000)} sale de tus cuentas y ya está descontado de tu disponible. Lo que va con tarjeta sube su deuda.`,
      ),
    ).toBeInTheDocument();
  });

  it('si todo sale de cuentas, la nota dice que ya está descontado', () => {
    monthly[MONTH] = [luz, agua];
    renderMes();
    expect(
      within(group('Fijos del mes')).getByText('Ya está descontado de tu disponible.'),
    ).toBeInTheDocument();
  });

  it('si todo va con tarjeta, la nota dice que no baja el disponible', () => {
    monthly[MONTH] = [netflix];
    renderMes();
    expect(
      within(group('Fijos del mes')).getByText(
        'Va con tarjeta: no baja tu disponible, sube su deuda.',
      ),
    ).toBeInTheDocument();
  });

  it('en otro mes no hay nota: el disponible solo descuenta el mes en curso', () => {
    monthly['2027-01'] = [{ ...luz, id: 'luz-ene', month: '2027-01' }];
    renderMes();
    fireEvent.click(screen.getByRole('button', { name: 'Mes siguiente' }));
    expect(within(group('Fijos del mes')).getByText('0 de 1 pagados')).toBeInTheDocument();
    expect(screen.queryByText(/descontado de tu disponible/)).not.toBeInTheDocument();
  });
});

describe('Mes › Fijos: aviso de meses pasados (D16)', () => {
  const nov = (id: string, name: string) => fx({ id, name, month: '2026-11' });

  it('un solo fijo de un mes: lo dice con el nombre del mes y lleva a ese mes', () => {
    const pendiente = nov('nov-luz', 'Luz de noviembre');
    collections.subscribeUnpaidFixeds = { items: [pendiente, luz], loading: false };
    monthly['2026-11'] = [pendiente];
    renderMes();
    expect(screen.getByText('Te quedó 1 fijo sin pagar de noviembre.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ver noviembre (1)' }));
    expect(screen.getByText('noviembre de 2026')).toBeInTheDocument();
    expect(within(group('Los pagas tú')).getByText('Luz de noviembre')).toBeInTheDocument();
    // El aviso es del mes en curso: en noviembre ya no sale.
    expect(screen.queryByText(/Te quedó/)).not.toBeInTheDocument();
  });

  it('varios meses: dice el total y ofrece un botón por mes, del más reciente al más viejo', () => {
    collections.subscribeUnpaidFixeds = {
      items: [
        nov('nov-a', 'A'),
        nov('nov-b', 'B'),
        fx({ id: 'oct-a', name: 'C', month: '2026-10' }),
        fx({ id: 'nov-na', name: 'D', month: '2026-11', notApplicable: true }),
      ],
      loading: false,
    };
    renderMes();
    expect(
      screen.getByText('Te quedaron 3 fijos sin pagar de meses anteriores.'),
    ).toBeInTheDocument();
    const buttons = screen.getAllByRole('button', { name: /^Ver (noviembre|octubre)/ });
    expect(buttons.map((b) => b.textContent)).toEqual(['Ver noviembre (2)', 'Ver octubre (1)']);
  });

  it('sin fijos pendientes de meses pasados no hay aviso', () => {
    collections.subscribeUnpaidFixeds = { items: [luz], loading: false };
    renderMes();
    expect(screen.queryByText(/sin pagar de/)).not.toBeInTheDocument();
  });
});

describe('Mes › Fijos: hoja de acciones (D21)', () => {
  const openSheet = (name: string) => {
    const row = screen.getAllByRole('listitem').find((li) => within(li).queryByText(name));
    fireEvent.click(within(row!).getByRole('button'));
    return screen.getByRole('dialog', { name });
  };

  it('un fijo sin pagar ofrece pagar, "Ya lo anoté", "Este mes no aplica" y "Eliminar del mes"', () => {
    renderMes();
    const sheet = openSheet('Luz');
    for (const action of ['Pagar', 'Ya lo anoté', 'Este mes no aplica', 'Eliminar del mes']) {
      expect(within(sheet).getByRole('button', { name: action })).toBeInTheDocument();
    }
    expect(within(sheet).queryByRole('button', { name: 'Deshacer pago' })).not.toBeInTheDocument();
  });

  it('"Pagar" abre la confirmación y confirmar paga ESE fijo con su monto y su medio', async () => {
    renderMes();
    fireEvent.click(within(openSheet('Luz')).getByRole('button', { name: 'Pagar' }));
    // La hoja se cerró y quedó la confirmación del pago.
    expect(screen.queryByRole('button', { name: 'Este mes no aplica' })).not.toBeInTheDocument();
    const modal = screen.getByRole('dialog', { name: 'Pagar: Luz' });

    fireEvent.click(within(modal).getByRole('button', { name: 'Confirmar pago' }));

    await waitFor(() =>
      expect(repo.payFixed).toHaveBeenCalledWith(
        'uid-1',
        luz,
        expect.objectContaining({ amount: 200_000, paymentMethod: accountRef('nequi') }),
      ),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('"Ya lo anoté" abre el enlace con un movimiento ya anotado', () => {
    renderMes();
    fireEvent.click(within(openSheet('Luz')).getByRole('button', { name: 'Ya lo anoté' }));
    expect(screen.getByRole('dialog', { name: 'Ya lo anoté: Luz' })).toBeInTheDocument();
  });

  it('un fijo que se cobra solo también abre su hoja', () => {
    renderMes();
    const sheet = openSheet('Netflix');
    expect(within(sheet).getByRole('button', { name: 'Pagar' })).toBeInTheDocument();
  });

  it('"Este mes no aplica" lo marca y cierra la hoja', async () => {
    renderMes();
    fireEvent.click(within(openSheet('Luz')).getByRole('button', { name: 'Este mes no aplica' }));
    expect(repo.markFixedNotApplicable).toHaveBeenCalledWith('uid-1', 'luz');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('si no se pudo guardar "no aplica", lo avisa', async () => {
    repo.markFixedNotApplicable.mockRejectedValueOnce(new Error('sin permiso'));
    renderMes();
    fireEvent.click(within(openSheet('Luz')).getByRole('button', { name: 'Este mes no aplica' }));
    await waitFor(() =>
      expect(useToastStore.getState().error?.text).toMatch(/No se pudo guardar el cambio/),
    );
  });

  it('"Eliminar del mes" pide confirmar y lo quita', async () => {
    renderMes();
    fireEvent.click(within(openSheet('Luz')).getByRole('button', { name: 'Eliminar del mes' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Luz'));
    expect(repo.deleteFixedMonthly).toHaveBeenCalledWith('uid-1', luz);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('"Eliminar del mes" no borra nada si no se confirma', () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    renderMes();
    fireEvent.click(within(openSheet('Luz')).getByRole('button', { name: 'Eliminar del mes' }));
    expect(repo.deleteFixedMonthly).not.toHaveBeenCalled();
  });

  it('un fijo que no aplica solo ofrece "Este mes sí aplica" y "Eliminar del mes"', () => {
    renderMes();
    const sheet = openSheet('Gas');
    expect(within(sheet).queryByRole('button', { name: 'Pagar' })).not.toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Eliminar del mes' })).toBeInTheDocument();

    fireEvent.click(within(sheet).getByRole('button', { name: 'Este mes sí aplica' }));
    expect(repo.markFixedApplicable).toHaveBeenCalledWith('uid-1', 'gas');
  });

  it('un fijo pagado solo ofrece "Deshacer pago" (no se puede eliminar del mes)', async () => {
    renderMes();
    fireEvent.click(screen.getByRole('button', { name: 'VER' }));
    const sheet = openSheet('Arriendo');
    expect(
      within(sheet).queryByRole('button', { name: 'Eliminar del mes' }),
    ).not.toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Pagar' })).not.toBeInTheDocument();

    fireEvent.click(within(sheet).getByRole('button', { name: 'Deshacer pago' }));
    expect(window.confirm).toHaveBeenCalled();
    expect(repo.revertFixedPayment).toHaveBeenCalledWith('uid-1', arriendo);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('si el fijo se paga con la hoja abierta (auto-pago u otro dispositivo), la hoja deja de ofrecer pagarlo', () => {
    const view = renderMes();
    const sheet = openSheet('Luz');
    expect(within(sheet).getByRole('button', { name: 'Pagar' })).toBeInTheDocument();

    monthly[MONTH] = [{ ...luz, status: 'paid', paidAmount: 200_000, transactionId: 'txn-luz' }];
    view.rerender(mesTree());

    const updated = screen.getByRole('dialog', { name: 'Luz' });
    expect(within(updated).queryByRole('button', { name: 'Pagar' })).not.toBeInTheDocument();
    expect(within(updated).getByRole('button', { name: 'Deshacer pago' })).toBeInTheDocument();
  });

  it('si no se pudo deshacer el pago, lo avisa', async () => {
    repo.revertFixedPayment.mockRejectedValueOnce(new Error('sin conexión'));
    renderMes();
    fireEvent.click(screen.getByRole('button', { name: 'VER' }));
    fireEvent.click(within(openSheet('Arriendo')).getByRole('button', { name: 'Deshacer pago' }));
    await waitFor(() =>
      expect(useToastStore.getState().error?.text).toMatch(/No se pudo deshacer el pago/),
    );
  });
});

describe('Mes › Fijos: carga y aviso de sincronizar', () => {
  it('mientras carga el mes lo dice, sin grupos ni invitación a generar', () => {
    monthlyLoading = true;
    renderMes();
    expect(screen.getByText('Cargando…')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Fijos del mes' })).not.toBeInTheDocument();
    expect(screen.queryByText(/No has generado/)).not.toBeInTheDocument();
  });

  it('si los fijos configurados cambiaron, lo avisa; cerrado el aviso queda un acceso corto', () => {
    // Solo Luz sigue configurado: los demás fijos del mes sobran y el aviso propone quitarlos.
    collections.subscribeFixedTemplates = {
      items: [makeTemplate({ id: 'tpl-luz', name: 'Luz', budgetedAmount: 200_000 })],
      loading: false,
    };
    monthly[MONTH] = [luz, agua];
    renderMes();
    expect(screen.getByText('1 cambio de la plantilla para este mes')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar aviso' }));
    expect(screen.queryByText(/de la plantilla para este mes/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Actualizar fijos del mes (1 cambio)' }));
    expect(screen.getByRole('dialog', { name: 'Actualizar fijos del mes' })).toBeInTheDocument();
  });
});

describe('Mes › Fijos: mes sin fijos', () => {
  it('con un solo fijo configurado lo dice en singular', () => {
    monthly = {};
    collections.subscribeFixedTemplates = {
      items: [makeTemplate({ id: 'tpl-a' })],
      loading: false,
    };
    renderMes();
    expect(screen.getByRole('button', { name: 'Generar 1 fijo del mes' })).toBeInTheDocument();
  });

  it('mientras cargan los fijos configurados no invita a configurarlos ni a generar', () => {
    monthly = {};
    collections.subscribeFixedTemplates = { items: [], loading: true };
    renderMes();
    expect(screen.queryByText(/Aún no tienes fijos configurados/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Generar/ })).not.toBeInTheDocument();
  });

  it('con fijos configurados ofrece generar los del mes', () => {
    monthly = {};
    collections.subscribeFixedTemplates = {
      items: [makeTemplate({ id: 'tpl-a' }), makeTemplate({ id: 'tpl-b' })],
      loading: false,
    };
    renderMes();
    fireEvent.click(screen.getByRole('button', { name: 'Generar 2 fijos del mes' }));
    expect(repo.generateFixedMonthly).toHaveBeenCalledWith('uid-1', MONTH);
  });

  it('sin fijos configurados invita a configurarlos', () => {
    monthly = {};
    renderMes();
    expect(screen.getByRole('link', { name: 'Configúralos aquí' })).toHaveAttribute(
      'href',
      '/mas/fijos',
    );
  });

  it('con fijos, "Configurar mis fijos" lleva a la plantilla', () => {
    renderMes();
    expect(screen.getByRole('link', { name: 'Configurar mis fijos' })).toHaveAttribute(
      'href',
      '/mas/fijos',
    );
  });
});

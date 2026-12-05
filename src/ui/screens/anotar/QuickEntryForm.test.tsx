import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRef } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QuickEntryForm } from './QuickEntryForm';
import { useEntryPrefsStore } from '../../../store/entryPrefsStore';
import { track } from '../../../data/usageTracker';
import { buildConceptMemory, frequentConcepts } from '../../../domain/conceptMemory';
import { buildEntryRefLists } from '../../../domain/entryRefOptions';
import { HORMIGA_TAG, type Category, type TransactionDraft } from '../../../domain/types';
import { daysAgoDateInput, toDateInputValue } from '../../../lib/date';
import {
  accountRef,
  cardRef,
  makeAccount,
  makeCard,
  makeTxn,
} from '../../../domain/__tests__/fixtures';
import type { QuickEntryFormProps } from './QuickEntryFormProps';
import type { QuickEntryFormHandle } from './QuickEntryFormHandle';

// CLAUDE.md §16.1 — Formulario de la pantalla Anotar. Sin Firestore: los datos llegan por props y el
// guardado es un callback (la pantalla lo conecta con `saveNew`).
vi.mock('../../../data/usageTracker', () => ({ track: vi.fn() }));

const category = (id: string, name: string, icon: string, sortOrder: number) =>
  ({ id, name, icon, sortOrder, archived: false, isSystem: false }) as unknown as Category;
const comidas = category('cat-comidas', 'Comidas', '🍔', 0);
const mercado = category('cat-mercado', 'Mercado', '🛒', 1);
const otros = category('cat-otros', 'Otros', '✨', 2);

const lists = buildEntryRefLists({
  accounts: [
    makeAccount({ id: 'nequi', name: 'Nequi', sortOrder: 0 }),
    makeAccount({ id: 'ahorros', name: 'Ahorros', sortOrder: 1 }),
    makeAccount({ id: 'usd', name: 'Global66', foreignCurrency: 'USD' }),
  ],
  cards: [makeCard({ id: 'tc', name: 'Davivienda' })],
  loans: [],
});

// Dos cafés con tarjeta (el último por 9.500, antojo) y un almuerzo: "Café" es frecuente.
const history = [
  makeTxn({ concept: 'Café', amount: 9_000, source: cardRef('tc'), tags: [HORMIGA_TAG] }),
  makeTxn({ concept: 'Café', amount: 9_500, source: cardRef('tc'), tags: [HORMIGA_TAG] }),
  makeTxn({ concept: 'Almuerzo', amount: 28_000, categoryId: 'cat-comidas' }),
  makeTxn({ concept: 'Mercado D1', amount: 186_000, categoryId: 'cat-mercado' }),
];
const memory = buildConceptMemory(history, { timeOf: (t) => history.indexOf(t) });

function renderForm(overrides: Partial<QuickEntryFormProps> = {}) {
  const props: QuickEntryFormProps = {
    categories: [comidas, mercado, otros],
    lists,
    memory,
    frequents: frequentConcepts(memory),
    antojoCap: 15_000,
    onSave: vi.fn().mockResolvedValue(undefined),
    onMoreOptions: vi.fn(),
    ...overrides,
  };
  render(<QuickEntryForm {...props} />);
  return props;
}

const amountInput = () => screen.getByLabelText('Monto') as HTMLInputElement;
const conceptInput = () => screen.getByLabelText('Concepto') as HTMLInputElement;
const saveButton = () => screen.getByRole('button', { name: 'Guardar' });
const savedDraft = (props: QuickEntryFormProps) =>
  vi.mocked(props.onSave).mock.calls[0]![0] as TransactionDraft;

beforeEach(() => {
  useEntryPrefsStore.setState({
    refsByType: {
      expense: { source: accountRef('nequi'), destination: null },
      income: { source: null, destination: accountRef('ahorros') },
    },
  });
});

describe('QuickEntryForm', () => {
  it('abre en Gasto con el medio recordado y Guardar apagado hasta tener monto y categoría', () => {
    renderForm();
    expect(screen.getByRole('tab', { name: 'Gasto' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Medio de pago')).toHaveValue('account:nequi');
    expect(saveButton()).toBeDisabled();
    fireEvent.change(amountInput(), { target: { value: '28000' } });
    expect(saveButton()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Comidas/ }));
    expect(saveButton()).toBeEnabled();
  });

  it('un frecuente llena monto, concepto, categoría, medio y antojo, pero no guarda', () => {
    const props = renderForm();
    fireEvent.click(screen.getByRole('button', { name: /Café/ }));
    expect(props.onSave).not.toHaveBeenCalled();
    expect(amountInput()).toHaveValue('9.500');
    expect(conceptInput()).toHaveValue('Café');
    expect(screen.getByRole('button', { name: /Comidas/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Medio de pago')).toHaveValue('card:tc');
    expect(screen.getByRole('button', { name: /Antojo/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('escribir un concepto conocido elige su categoría; uno a medias muestra sugerencias', () => {
    renderForm();
    fireEvent.change(conceptInput(), { target: { value: 'merc' } });
    expect(screen.getByRole('button', { name: /Mercado D1/ })).toBeInTheDocument();
    fireEvent.change(conceptInput(), { target: { value: 'almuerzo' } });
    expect(screen.getByRole('button', { name: /Comidas/ })).toHaveAttribute('aria-pressed', 'true');
    // Concepto conocido: ya no se sugiere nada.
    expect(screen.queryByRole('button', { name: /Mercado D1/ })).not.toBeInTheDocument();
  });

  it('guardar arma el gasto, no navega y deja el formulario listo conservando la fecha', async () => {
    const props = renderForm();
    fireEvent.click(screen.getByRole('button', { name: 'Ayer' }));
    fireEvent.change(amountInput(), { target: { value: '42000' } });
    fireEvent.click(screen.getByRole('button', { name: /Mercado/ }));
    fireEvent.click(saveButton());

    await waitFor(() => expect(props.onSave).toHaveBeenCalledTimes(1));
    const draft = savedDraft(props);
    expect(draft).toMatchObject({
      type: 'expense',
      amount: 42_000,
      concept: 'Mercado', // sin concepto escrito: el nombre de la categoría
      categoryId: 'cat-mercado',
      source: accountRef('nequi'),
      destination: null,
      tags: [],
    });
    expect(toDateInputValue(draft.date)).toBe(daysAgoDateInput(1));
    expect(vi.mocked(props.onSave).mock.calls[0]![1]).toMatch(/^Mercado \$\s?42\.000$/);

    // Listo para el siguiente: vacío, con la misma fecha y el mismo medio.
    await waitFor(() => expect(amountInput()).toHaveValue(''));
    expect(screen.getByRole('button', { name: 'Ayer' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/Anotando en ayer/)).toBeInTheDocument();
    expect(screen.getByLabelText('Medio de pago')).toHaveValue('account:nequi');
    expect(useEntryPrefsStore.getState().refsByType.expense?.source).toEqual(accountRef('nequi'));
  });

  it('el antojo se sugiere en una compra barata y se puede quitar', async () => {
    const props = renderForm();
    fireEvent.change(amountInput(), { target: { value: '6500' } });
    const antojo = screen.getByRole('button', { name: /Antojo/ });
    expect(antojo).toHaveAttribute('aria-pressed', 'true');
    expect(antojo).toHaveTextContent('sugerido');
    fireEvent.click(antojo);
    expect(antojo).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: /Otros/ }));
    fireEvent.click(saveButton());
    await waitFor(() => expect(props.onSave).toHaveBeenCalled());
    expect(savedDraft(props).tags).toEqual([]);
  });

  it('un ingreso llega a la cuenta recordada para ingresos y no pide categoría', async () => {
    const props = renderForm();
    fireEvent.click(screen.getByRole('tab', { name: 'Ingreso' }));
    expect(screen.getByLabelText('Llega a')).toHaveValue('account:ahorros');
    expect(screen.queryByRole('button', { name: /Comidas/ })).not.toBeInTheDocument();
    fireEvent.change(amountInput(), { target: { value: '1000000' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(props.onSave).toHaveBeenCalled());
    expect(savedDraft(props)).toMatchObject({
      type: 'income',
      concept: 'Ingreso',
      source: null,
      destination: accountRef('ahorros'),
    });
    // Tras guardar sigue en Ingreso (se conserva el tipo mientras se anotan varios).
    expect(screen.getByRole('tab', { name: 'Ingreso' })).toHaveAttribute('aria-selected', 'true');
  });

  it('una transferencia a la misma cuenta avisa y no deja guardar', () => {
    renderForm();
    fireEvent.click(screen.getByRole('tab', { name: 'Transferir' }));
    fireEvent.change(amountInput(), { target: { value: '100000' } });
    fireEvent.change(screen.getByLabelText('Llega a'), { target: { value: 'account:nequi' } });
    expect(screen.getByText('Elige dos cuentas distintas')).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Llega a'), { target: { value: 'account:ahorros' } });
    expect(saveButton()).toBeEnabled();
    expect(screen.getByText(/No cuenta como gasto/)).toBeInTheDocument();
  });

  it('un medio recordado en divisa cuenta como sin elegir', () => {
    useEntryPrefsStore.setState({
      refsByType: { expense: { source: accountRef('usd'), destination: null } },
    });
    renderForm();
    expect(screen.getByLabelText('Medio de pago')).toHaveValue('');
    fireEvent.change(amountInput(), { target: { value: '5000' } });
    fireEvent.click(screen.getByRole('button', { name: /Comidas/ }));
    expect(screen.getByText('Elige el medio de pago')).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it('"Más opciones" lleva lo que ya se escribió al formulario completo', () => {
    const props = renderForm();
    fireEvent.change(amountInput(), { target: { value: '9000' } });
    fireEvent.change(conceptInput(), { target: { value: 'Café' } });
    fireEvent.click(screen.getByRole('button', { name: /Más opciones/ }));
    expect(props.onMoreOptions).toHaveBeenCalledWith({
      type: 'expense',
      amount: '9000',
      concept: 'Café',
      categoryId: 'cat-comidas',
      source: accountRef('nequi'),
      destination: null,
      date: daysAgoDateInput(0),
      hormiga: true,
    });
  });

  it('si guardar falla, muestra el error y conserva lo escrito', async () => {
    renderForm({ onSave: vi.fn().mockRejectedValue(new Error('sin espacio')) });
    fireEvent.change(amountInput(), { target: { value: '28000' } });
    fireEvent.click(screen.getByRole('button', { name: /Comidas/ }));
    fireEvent.click(saveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(/sin espacio/);
    expect(amountInput()).toHaveValue('28.000');
  });

  it('el error se borra en cuanto el dueño cambia algo', async () => {
    renderForm({ onSave: vi.fn().mockRejectedValue(new Error('sin espacio')) });
    fireEvent.change(amountInput(), { target: { value: '28000' } });
    fireEvent.click(screen.getByRole('button', { name: /Comidas/ }));
    fireEvent.click(saveButton());
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ayer' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText(/Anotando en ayer/)).toBeInTheDocument();
  });

  it('pasar a "Más opciones" se mide como traspaso, no como abandono', () => {
    vi.mocked(track).mockClear();
    const { onMoreOptions } = renderForm();
    fireEvent.click(screen.getByRole('button', { name: /Comidas/ }));
    fireEvent.click(screen.getByRole('button', { name: /Más opciones/ }));
    expect(onMoreOptions).toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith(
      'capture_handoff',
      expect.objectContaining({ mode: 'new', surface: 'anotar', fields: 'category' }),
    );
  });

  it('ponerse al día desde el aviso: fecha en "Ayer" y el cursor en el monto', async () => {
    const ref = createRef<QuickEntryFormHandle>();
    const props = renderForm({ ref });
    act(() => ref.current!.startCatchUp());
    expect(screen.getByRole('button', { name: 'Ayer' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(amountInput()).toHaveFocus());

    fireEvent.change(amountInput(), { target: { value: '12000' } });
    fireEvent.click(screen.getByRole('button', { name: /Comidas/ }));
    fireEvent.click(saveButton());
    await waitFor(() => expect(props.onSave).toHaveBeenCalled());
    expect(toDateInputValue(savedDraft(props).date)).toBe(daysAgoDateInput(1));
  });
});

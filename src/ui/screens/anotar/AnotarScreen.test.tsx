import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AnotarScreen } from './AnotarScreen';
import { useEntryReminderStore } from '../../../store/entryReminderStore';
import { track } from '../../../data/usageTracker';
import { buildEntryRefLists } from '../../../domain/entryRefOptions';
import { makeAccount } from '../../../domain/__tests__/fixtures';
import type { AnotarData } from './AnotarData';

// Pantalla Anotar (CLAUDE.md §16.1): aquí solo se prueba lo que decide la pantalla (cuándo se ve el
// aviso de "ayer"). Los datos llegan de un `useAnotarData` falso; cada pieza tiene sus propios tests.
vi.mock('../../../data/usageTracker', () => ({ track: vi.fn() }));
vi.mock('../../hooks/useQueuedTransactionSave', () => ({
  useQueuedTransactionSave: () => ({ saveNew: vi.fn() }),
}));
const data: AnotarData = {
  categories: [],
  lists: buildEntryRefLists({ accounts: [makeAccount()], cards: [], loans: [] }),
  memory: new Map(),
  frequents: [],
  noAccounts: false,
  spending: null,
  latest: [],
  allCategories: [],
  nameOf: () => '—',
  missedDay: '2026-12-04',
};
let current = data;
vi.mock('./useAnotarData', () => ({ useAnotarData: () => current }));

function renderScreen() {
  render(
    <MemoryRouter>
      <AnotarScreen />
    </MemoryRouter>,
  );
}
const banner = () => screen.queryByRole('button', { name: /Ayer no anotaste nada/ });

beforeEach(() => {
  vi.clearAllMocks();
  current = data;
  useEntryReminderStore.setState({ dismissedDay: null });
});

describe('AnotarScreen — aviso "Ayer no anotaste nada"', () => {
  it('se ve si ayer no se anotó nada, y queda en el registro de uso', () => {
    renderScreen();
    expect(banner()).toBeInTheDocument();
    expect(track).toHaveBeenCalledWith('reminder_show');
  });

  it('no se ve si no hay que avisar', () => {
    current = { ...data, missedDay: null };
    renderScreen();
    expect(banner()).not.toBeInTheDocument();
    expect(track).not.toHaveBeenCalledWith('reminder_show');
  });

  it('"No gasté nada" lo cierra por ese día', () => {
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: 'No gasté nada' }));
    expect(banner()).not.toBeInTheDocument();
    expect(useEntryReminderStore.getState().dismissedDay).toBe('2026-12-04');
  });

  it('cerrado un día, otro día sin anotar vuelve a avisar', () => {
    useEntryReminderStore.setState({ dismissedDay: '2026-12-03' });
    renderScreen();
    expect(banner()).toBeInTheDocument();
  });

  it('"Anotar ›" lo oculta y deja el formulario en "Ayer" con el cursor en el monto', async () => {
    renderScreen();
    fireEvent.click(banner()!);
    expect(banner()).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ayer' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(screen.getByLabelText('Monto')).toHaveFocus());
    // No es "No gasté nada": si vuelve sin anotar, el aviso sigue pendiente.
    expect(useEntryReminderStore.getState().dismissedDay).toBeNull();
  });
});

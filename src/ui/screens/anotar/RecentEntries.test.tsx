import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { RecentEntries } from './RecentEntries';
import { makeTransaction } from '../../testing/makeTransaction';
import type { Category, Transaction } from '../../../domain/types';

// "Lo último que anotaste" en Anotar (CLAUDE.md §16.1). El orden lo decide el dominio.
const comidas = { id: 'cat-comidas', name: 'Comidas', icon: '🍔' } as unknown as Category;

function renderList(transactions: Transaction[], onSelect = vi.fn()) {
  render(
    <MemoryRouter>
      <RecentEntries
        transactions={transactions}
        categories={[comidas]}
        nameOf={() => 'Nequi'}
        onSelect={onSelect}
      />
    </MemoryRouter>,
  );
  return onSelect;
}

describe('RecentEntries', () => {
  it('muestra cada movimiento con su día, su ícono y su medio', () => {
    renderList([makeTransaction({ id: 't1', concept: 'Café' })]);
    expect(screen.getByText('Lo último que anotaste')).toBeInTheDocument();
    expect(screen.getByText('Café')).toBeInTheDocument();
    expect(screen.getByText('Hoy · Gasto · Nequi')).toBeInTheDocument();
    expect(screen.getByText('🍔')).toBeInTheDocument();
  });

  it('"Ver todo" lleva al Registro', () => {
    renderList([makeTransaction({ id: 't1' })]);
    expect(screen.getByRole('link', { name: 'Ver todo ›' })).toHaveAttribute('href', '/registro');
  });

  it('tocar un movimiento lo entrega para editarlo', () => {
    const txn = makeTransaction({ id: 't1', concept: 'Taxi' });
    const onSelect = renderList([txn]);
    fireEvent.click(screen.getByRole('button', { name: /Taxi/ }));
    expect(onSelect).toHaveBeenCalledWith(txn);
  });

  it('sin movimientos no se muestra', () => {
    renderList([]);
    expect(screen.queryByText('Lo último que anotaste')).not.toBeInTheDocument();
  });
});

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useOutletContext } from 'react-router-dom';
import { MesScreen } from './MesScreen';
import type { MesOutletContext } from './MesOutletContext';

// Marco de la pantalla Mes (Etapa 3, T3): cada vista tiene su ruta y el mes que se mira es de la
// pantalla, no de la vista, así que no se pierde al pasar de Fijos a Presupuestos.
vi.mock('../../components/DisponibleRealBar', () => ({ DisponibleRealBar: () => null }));
vi.mock('../../hooks/useTodayKey', () => ({ useTodayKey: () => '2026-12-18' }));

function View({ name }: { name: string }) {
  const { month } = useOutletContext<MesOutletContext>();
  return (
    <p>
      {name} · {month}
    </p>
  );
}

function renderMes(path = '/mes') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/mes" element={<MesScreen />}>
          <Route index element={<View name="fijos" />} />
          <Route path="presupuestos" element={<View name="presupuestos" />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('MesScreen', () => {
  it('abre en el mes en curso, con la vista Fijos', () => {
    renderMes();
    expect(screen.getByRole('heading', { name: 'Mes' })).toBeInTheDocument();
    expect(screen.getByText('fijos · 2026-12')).toBeInTheDocument();
  });

  it('el mes elegido se conserva al pasar de Fijos a Presupuestos y volver', () => {
    renderMes();
    fireEvent.click(screen.getByRole('button', { name: 'Mes siguiente' }));
    expect(screen.getByText('fijos · 2027-01')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Presupuestos' }));
    expect(screen.getByText('presupuestos · 2027-01')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Fijos' }));
    expect(screen.getByText('fijos · 2027-01')).toBeInTheDocument();
  });

  it('cada vista tiene su ruta: /mes/presupuestos abre Presupuestos', () => {
    renderMes('/mes/presupuestos');
    expect(screen.getByText('presupuestos · 2026-12')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Presupuestos' })).toHaveAttribute(
      'href',
      '/mes/presupuestos',
    );
    expect(screen.getByRole('link', { name: 'Fijos' })).toHaveAttribute('href', '/mes');
  });
});

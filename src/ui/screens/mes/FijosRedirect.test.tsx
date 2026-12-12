import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { FijosRedirect } from './FijosRedirect';

// La pantalla Fijos pasó a ser Mes: los enlaces viejos siguen llegando a su vista.
function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/fijos" element={<FijosRedirect />} />
        <Route path="/mes" element={<p>vista fijos</p>} />
        <Route path="/mes/presupuestos" element={<p>vista presupuestos</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('FijosRedirect', () => {
  it('/fijos lleva a la vista Fijos de Mes', () => {
    renderAt('/fijos');
    expect(screen.getByText('vista fijos')).toBeInTheDocument();
  });

  it('/fijos?tab=presupuestos lleva a la vista Presupuestos de Mes', () => {
    renderAt('/fijos?tab=presupuestos');
    expect(screen.getByText('vista presupuestos')).toBeInTheDocument();
  });

  it('con otra pestaña en la query cae en la vista Fijos', () => {
    renderAt('/fijos?tab=gastos');
    expect(screen.getByText('vista fijos')).toBeInTheDocument();
  });
});

import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppLayout } from './AppLayout';

// Barra inferior interina (CLAUDE.md §8): Anotar · Resumen · Registro · Mes · Más. Cada destino lleva su
// `data-track` (T3): el registro de uso distingue así un toque en la barra de otro enlace a esa ruta.
vi.mock('./components/UsageWatcher', () => ({ UsageWatcher: () => null }));
vi.mock('./components/MonthlyRolloverWatcher', () => ({ MonthlyRolloverWatcher: () => null }));
vi.mock('./components/AutoPayWatcher', () => ({ AutoPayWatcher: () => null }));
vi.mock('./components/BudgetAlertWatcher', () => ({ BudgetAlertWatcher: () => null }));

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="*" element={<p>contenido</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  return within(screen.getByRole('navigation'));
}

describe('AppLayout: barra inferior', () => {
  it('tiene los cinco destinos, en orden, cada uno con su ruta y su id de registro de uso', () => {
    const nav = renderAt('/');
    const links = nav.getAllByRole('link').map((link) => ({
      text: link.textContent,
      href: link.getAttribute('href'),
      track: link.getAttribute('data-track'),
    }));
    expect(links).toEqual([
      { text: 'Anotar', href: '/', track: 'nav_anotar' },
      { text: 'Resumen', href: '/resumen', track: 'nav_resumen' },
      { text: 'Registro', href: '/registro', track: 'nav_registro' },
      { text: 'Mes', href: '/mes', track: 'nav_mes' },
      { text: 'Más', href: '/mas', track: 'nav_mas' },
    ]);
  });

  it('"Mes" queda marcado en sus dos vistas', () => {
    const nav = renderAt('/mes/presupuestos');
    expect(nav.getByRole('link', { name: 'Mes' })).toHaveAttribute('aria-current', 'page');
    expect(nav.getByRole('link', { name: 'Anotar' })).not.toHaveAttribute('aria-current');
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Toast } from './Toast';
import { useToastStore } from '../../store/toastStore';

// Aviso breve global: confirma al guardar y permite "Deshacer" (CLAUDE.md §16.1).
beforeEach(() => {
  vi.useFakeTimers();
  useToastStore.setState({ toast: null, error: null });
});
afterEach(() => vi.useRealTimers());

describe('Toast', () => {
  it('sin aviso, la región de anuncios queda montada pero vacía', () => {
    render(<Toast />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('muestra el texto y se oculta solo', () => {
    render(<Toast />);
    act(() => useToastStore.getState().show('Cambios guardados'));
    expect(screen.getByRole('status')).toHaveTextContent('Cambios guardados');
    expect(screen.queryByRole('button', { name: 'Deshacer' })).not.toBeInTheDocument();

    act(() => vi.advanceTimersByTime(4000));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('"Deshacer" ejecuta la acción y cierra el aviso', () => {
    const undo = vi.fn();
    render(<Toast />);
    act(() => useToastStore.getState().show('Guardado · Café $9.500', { undo }));

    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
    expect(undo).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('un aviso nuevo reemplaza al anterior y reinicia el tiempo', () => {
    render(<Toast />);
    act(() => useToastStore.getState().show('Primero'));
    act(() => vi.advanceTimersByTime(3000));
    act(() => useToastStore.getState().show('Segundo'));
    act(() => vi.advanceTimersByTime(3000));
    expect(screen.getByRole('status')).toHaveTextContent('Segundo');
  });

  it('los errores se muestran en rojo con texto blanco fijo (legible en todos los temas)', () => {
    render(<Toast />);
    act(() => useToastStore.getState().show('No se pudo guardar', { tone: 'error' }));
    const pill = screen.getByText('No se pudo guardar').parentElement!;
    expect(pill).toHaveClass('bg-red-600', 'text-[#ffffff]');
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo guardar');
  });

  it('un error no se oculta solo: se queda hasta que se cierra', () => {
    render(<Toast />);
    act(() => useToastStore.getState().show('No se pudo guardar', { tone: 'error' }));
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo guardar');

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(screen.getByRole('alert')).toBeEmptyDOMElement();
  });

  it('un aviso posterior no tapa el error: se ven los dos', () => {
    const undo = vi.fn();
    render(<Toast />);
    act(() => useToastStore.getState().show('No se pudo guardar', { tone: 'error' }));
    act(() => useToastStore.getState().show('Guardado · Pan $3.000', { undo }));

    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo guardar');
    expect(screen.getByRole('status')).toHaveTextContent('Guardado · Pan $3.000');
    expect(screen.getByRole('button', { name: 'Deshacer' })).toBeInTheDocument();
  });

  it('al desmontarse (cerrar sesión) no deja avisos guardados', () => {
    const { unmount } = render(<Toast />);
    act(() => useToastStore.getState().show('Guardado · Café $9.500', { undo: vi.fn() }));
    act(() => useToastStore.getState().show('No se pudo guardar', { tone: 'error' }));
    unmount();
    expect(useToastStore.getState().toast).toBeNull();
    expect(useToastStore.getState().error).toBeNull();
  });
});

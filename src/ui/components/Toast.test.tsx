import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Toast } from './Toast';
import { useToastStore } from '../../store/toastStore';

// Aviso breve global: confirma al guardar y permite "Deshacer" (CLAUDE.md §16.1).
beforeEach(() => {
  vi.useFakeTimers();
  useToastStore.setState({ toast: null });
});
afterEach(() => vi.useRealTimers());

describe('Toast', () => {
  it('no muestra nada sin aviso', () => {
    render(<Toast />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('muestra el texto y se oculta solo', () => {
    render(<Toast />);
    act(() => useToastStore.getState().show('Cambios guardados'));
    expect(screen.getByRole('status')).toHaveTextContent('Cambios guardados');
    expect(screen.queryByRole('button', { name: 'Deshacer' })).not.toBeInTheDocument();

    act(() => vi.advanceTimersByTime(4000));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('"Deshacer" ejecuta la acción y cierra el aviso', () => {
    const undo = vi.fn();
    render(<Toast />);
    act(() => useToastStore.getState().show('Guardado · Café $9.500', { undo }));

    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
    expect(undo).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('un aviso nuevo reemplaza al anterior y reinicia el tiempo', () => {
    render(<Toast />);
    act(() => useToastStore.getState().show('Primero'));
    act(() => vi.advanceTimersByTime(3000));
    act(() => useToastStore.getState().show('Segundo'));
    act(() => vi.advanceTimersByTime(3000));
    expect(screen.getByRole('status')).toHaveTextContent('Segundo');
  });

  it('los errores se anuncian como alerta', () => {
    render(<Toast />);
    act(() => useToastStore.getState().show('No se pudo guardar', { tone: 'error' }));
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo guardar');
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AntojoCapSection } from './AntojoCapSection';
import { useSessionStore } from '../../store/sessionStore';
import { useToastStore } from '../../store/toastStore';
import { setAntojoMaxPerPurchase, subscribeUserSettings } from '../../data/userRepository';
import { track } from '../../data/usageTracker';
import type { UserSettings } from '../../domain/types';

// Los ajustes llegan por la suscripción al documento del usuario; aquí se sirven de memoria.
let stored: Partial<UserSettings> = {};
vi.mock('../../data/userRepository', () => ({
  subscribeUserSettings: vi.fn((_uid: string, onChange: (s: UserSettings) => void) => {
    onChange(stored as UserSettings);
    return () => {};
  }),
  setAntojoMaxPerPurchase: vi.fn(async () => {}),
}));
vi.mock('../../data/usageTracker', () => ({ track: vi.fn() }));

/** `formatCop` usa espacio no separable: se normaliza para comparar textos. */
const text = (s: string | null | undefined) => (s ?? '').replace(/\s/g, ' ');

const input = () => screen.getByLabelText('Tope por compra para sugerir antojo');
const saveButton = () => screen.getByRole('button', { name: 'Guardar' });

beforeEach(() => {
  vi.clearAllMocks();
  stored = {};
  useSessionStore.setState({
    user: { uid: 'u1', email: null, displayName: null },
    access: 'allowed',
  });
  useToastStore.setState({ toast: null, error: null });
});

describe('AntojoCapSection (tope por compra en Ajustes)', () => {
  it('sin tope guardado muestra los $15.000 de siempre, sin opción de volver', () => {
    render(<AntojoCapSection />);
    expect(subscribeUserSettings).toHaveBeenCalled();
    expect(input()).toHaveValue('15.000');
    expect(text(screen.getByText(/se sugiere como antojo/).textContent)).toContain('$ 15.000');
    expect(screen.queryByRole('button', { name: /Volver a/ })).not.toBeInTheDocument();
    expect(saveButton()).toBeDisabled(); // nada que cambiar
  });

  it('guarda un tope nuevo sin esperar al servidor y registra solo el rango', () => {
    render(<AntojoCapSection />);
    fireEvent.change(input(), { target: { value: '20.000' } });
    fireEvent.click(saveButton());

    expect(setAntojoMaxPerPurchase).toHaveBeenCalledWith('u1', 20_000);
    expect(track).toHaveBeenCalledWith('antojo_cap_set', { bucket: '15k-50k' });
    expect(text(useToastStore.getState().toast?.text)).toBe(
      'Listo: se sugiere antojo hasta $ 20.000',
    );
  });

  it('no deja guardar un tope vacío o en cero', () => {
    render(<AntojoCapSection />);
    fireEvent.change(input(), { target: { value: '' } });
    expect(saveButton()).toBeDisabled();
    fireEvent.change(input(), { target: { value: '0' } });
    expect(saveButton()).toBeDisabled();
  });

  it('con un tope propio lo muestra y permite volver al de por defecto', () => {
    stored = { antojoMaxPerPurchase: 20_000 };
    render(<AntojoCapSection />);
    expect(input()).toHaveValue('20.000');

    fireEvent.click(screen.getByRole('button', { name: /Volver a/ }));
    expect(setAntojoMaxPerPurchase).toHaveBeenCalledWith('u1', null);
    expect(track).toHaveBeenCalledWith('antojo_cap_set', { reset: true });
    expect(text(useToastStore.getState().toast?.text)).toBe(
      'Listo: el tope de antojo vuelve a $ 15.000',
    );
  });

  it('si el servidor rechaza el cambio, lo avisa', async () => {
    vi.mocked(setAntojoMaxPerPurchase).mockRejectedValueOnce(new Error('sin permiso'));
    render(<AntojoCapSection />);
    fireEvent.change(input(), { target: { value: '9000' } });
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(useToastStore.getState().error?.text).toMatch(/No se pudo guardar el tope de antojo/),
    );
  });
});

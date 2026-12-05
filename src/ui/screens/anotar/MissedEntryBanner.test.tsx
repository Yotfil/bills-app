import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MissedEntryBanner } from './MissedEntryBanner';

// Aviso "Ayer no anotaste nada" (CLAUDE.md §16.1). Cuándo sale lo prueba el dominio.
describe('MissedEntryBanner', () => {
  it('"Anotar ›" lleva a ponerse al día', () => {
    const onCatchUp = vi.fn();
    render(<MissedEntryBanner onCatchUp={onCatchUp} onDismiss={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Ayer no anotaste nada/ }));
    expect(onCatchUp).toHaveBeenCalledTimes(1);
  });

  it('"No gasté nada" lo cierra', () => {
    const onDismiss = vi.fn();
    render(<MissedEntryBanner onCatchUp={vi.fn()} onDismiss={onDismiss} />);
    fireEvent.click(screen.getByRole('button', { name: 'No gasté nada' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

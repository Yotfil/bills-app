import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { UsageLogSection } from './UsageLogSection';
import { isIosDevice } from '../../lib/platform';

// En iPhone la descarga del registro deja la app sin datos (la ventana de "guardar archivo" de iOS
// cuelga el almacenamiento local): ahí no se ofrece y se manda al computador.
vi.mock('../../lib/platform', () => ({ isIosDevice: vi.fn() }));
vi.mock('../../data/usageRepository', () => ({ listUsageDays: vi.fn() }));
vi.mock('../../data/usageTracker', () => ({ flushUsage: vi.fn() }));

afterEach(() => vi.clearAllMocks());

describe('UsageLogSection', () => {
  it('fuera de iPhone ofrece descargar el registro', () => {
    vi.mocked(isIosDevice).mockReturnValue(false);
    render(<UsageLogSection />);
    expect(screen.getByRole('button', { name: 'Descargar registro' })).toBeInTheDocument();
    expect(screen.queryByText(/abre Mis Luks en un computador/)).not.toBeInTheDocument();
  });

  it('en iPhone no ofrece la descarga y explica dónde hacerla; el interruptor sigue', () => {
    vi.mocked(isIosDevice).mockReturnValue(true);
    render(<UsageLogSection />);
    expect(screen.queryByRole('button', { name: 'Descargar registro' })).not.toBeInTheDocument();
    expect(screen.getByText(/abre Mis Luks en un computador/)).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: 'Activar registro de uso en este dispositivo' }),
    ).toBeInTheDocument();
  });
});

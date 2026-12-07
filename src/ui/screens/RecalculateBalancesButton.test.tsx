import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Timestamp } from 'firebase/firestore';
import { RecalculateBalancesButton } from './RecalculateBalancesButton';
import { useSessionStore } from '../../store/sessionStore';
import { applyRecalculation, previewRecalculation } from '../../data/recalculationService';
import { track } from '../../data/usageTracker';
import type { RecalculationPreview } from '../../data/recalculationService';
import type { FixedPaymentAudit } from '../../domain/ledgerAudit';
import type { RecalculationPlan } from '../../domain/recalculation';

// Etapa 2, PR 6 — "Recalcular saldos" muestra primero qué cambiaría y solo escribe si el dueño confirma.
vi.mock('../../data/recalculationService', () => ({
  previewRecalculation: vi.fn(),
  applyRecalculation: vi.fn(async () => 'applied'),
}));
vi.mock('../../data/usageTracker', () => ({ track: vi.fn() }));

/** `formatCop` usa espacio no separable: se normaliza para comparar textos. */
const text = (s: string | null | undefined) => (s ?? '').replace(/\s/g, ' ');

const noIssues: FixedPaymentAudit = {
  duplicatePayments: [],
  orphanPayments: [],
  missingPayments: [],
  repeatedFixeds: [],
};
const emptyPlan: RecalculationPlan = { changes: [], seedBackfills: 0, patches: [] };

const desfasada: RecalculationPlan = {
  changes: [
    {
      entity: { kind: 'account', id: 'acc-1' },
      name: 'Bancolombia',
      measure: 'balance',
      currency: null,
      current: 900_000,
      correct: 950_000,
    },
  ],
  seedBackfills: 0,
  patches: [
    {
      entity: { kind: 'account', id: 'acc-1' },
      fields: { cachedBalance: 950_000 },
      before: { cachedBalance: 900_000 },
    },
  ],
};

const servePreview = (preview: Partial<RecalculationPreview>) =>
  vi
    .mocked(previewRecalculation)
    .mockResolvedValue({ plan: emptyPlan, audit: noIssues, ...preview });

const openReview = () => fireEvent.click(screen.getByRole('button', { name: 'Recalcular saldos' }));

beforeEach(() => {
  vi.clearAllMocks();
  useSessionStore.setState({
    user: { uid: 'u1', email: null, displayName: null },
    access: 'allowed',
  });
});

describe('RecalculateBalancesButton', () => {
  it('si todo cuadra lo dice y no ofrece corregir', async () => {
    servePreview({});
    render(<RecalculateBalancesButton />);
    openReview();

    expect(await screen.findByText(/Todo cuadra/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Corregir/ })).not.toBeInTheDocument();
    expect(track).toHaveBeenCalledWith('recalculate_preview', {
      changes: 0,
      backfills: 0,
      duplicates: 0,
      orphans: 0,
      missing: 0,
      repeated: 0,
    });
    expect(screen.getByRole('button', { name: 'Listo' })).toHaveAttribute(
      'data-track',
      'recalcular_listo',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(applyRecalculation).not.toHaveBeenCalled();
  });

  it('muestra el saldo desfasado y solo escribe al confirmar', async () => {
    servePreview({ plan: desfasada });
    render(<RecalculateBalancesButton />);
    openReview();

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Bancolombia');
    expect(text(dialog.textContent)).toContain('$ 900.000');
    expect(text(dialog.textContent)).toContain('$ 950.000');
    expect(text(dialog.textContent)).toContain('+$ 50.000');
    expect(applyRecalculation).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Corregir 1 saldo' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(applyRecalculation).toHaveBeenCalledWith('u1', desfasada);
    expect(track).toHaveBeenCalledWith('recalculate', { corrections: 1 });
    expect(screen.getByText('Listo: se corrigió 1 saldo.')).toBeInTheDocument();
  });

  it('si los saldos cambiaron desde la vista previa, no cierra: avisa y muestra lo nuevo', async () => {
    servePreview({ plan: desfasada });
    vi.mocked(applyRecalculation).mockResolvedValueOnce('stale');
    render(<RecalculateBalancesButton />);
    openReview();
    await screen.findByRole('dialog');

    fireEvent.click(screen.getByRole('button', { name: 'Corregir 1 saldo' }));

    expect(await screen.findByText(/cambiaron mientras revisabas/)).toBeInTheDocument();
    expect(previewRecalculation).toHaveBeenCalledTimes(2);
    expect(track).toHaveBeenCalledWith('recalculate_stale');
    expect(track).not.toHaveBeenCalledWith('recalculate', expect.anything());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('con solo semillas por guardar ofrece guardar el punto de partida', async () => {
    servePreview({
      plan: {
        changes: [],
        seedBackfills: 2,
        patches: [
          {
            entity: { kind: 'card', id: 'tc-1' },
            fields: { initialForeignDebts: {} },
            before: {},
          },
        ],
      },
    });
    render(<RecalculateBalancesButton />);
    openReview();

    expect(await screen.findByText(/2 saldos que no lo tenían/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar punto de partida' }));
    expect(
      await screen.findByText('Listo: quedó guardado el punto de partida de tus saldos.'),
    ).toBeInTheDocument();
    // Guardar solo puntos de partida no es "corregí saldos": no ensucia la señal de salud.
    expect(track).not.toHaveBeenCalledWith('recalculate', expect.anything());
  });

  it('si corregir falla, el modal sigue abierto con el error y no dice que quedó listo', async () => {
    servePreview({ plan: desfasada });
    vi.mocked(applyRecalculation).mockRejectedValueOnce(new Error('Sin señal'));
    render(<RecalculateBalancesButton />);
    openReview();
    await screen.findByRole('dialog');

    fireEvent.click(screen.getByRole('button', { name: 'Corregir 1 saldo' }));

    expect(await screen.findByText('Sin señal')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(track).toHaveBeenCalledWith('recalculate_error', { step: 'apply' });
    expect(track).not.toHaveBeenCalledWith('recalculate', expect.anything());
    expect(screen.queryByText(/^Listo:/)).not.toBeInTheDocument();

    // Cerrar limpia el error: al revisar de nuevo no reaparece.
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    openReview();
    await screen.findByRole('dialog');
    expect(screen.queryByText('Sin señal')).not.toBeInTheDocument();
  });

  it('si los saldos cambiaron y no se puede mostrar lo nuevo, muestra el error y no el aviso', async () => {
    servePreview({ plan: desfasada });
    vi.mocked(applyRecalculation).mockResolvedValueOnce('stale');
    render(<RecalculateBalancesButton />);
    openReview();
    await screen.findByRole('dialog');
    vi.mocked(previewRecalculation).mockRejectedValueOnce(new Error('Sin señal'));

    fireEvent.click(screen.getByRole('button', { name: 'Corregir 1 saldo' }));

    expect(await screen.findByText('Sin señal')).toBeInTheDocument();
    expect(screen.queryByText(/cambiaron mientras revisabas/)).not.toBeInTheDocument();
    expect(track).toHaveBeenCalledWith('recalculate_error', { step: 'apply' });
  });

  it('un segundo toque en corregir no escribe dos veces', async () => {
    servePreview({ plan: desfasada });
    render(<RecalculateBalancesButton />);
    openReview();
    await screen.findByRole('dialog');

    const confirm = screen.getByRole('button', { name: 'Corregir 1 saldo' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(applyRecalculation).toHaveBeenCalledTimes(1);
  });

  it('explica el pago de un fijo que figura sin pagar', async () => {
    servePreview({
      audit: {
        ...noIssues,
        orphanPayments: [
          {
            fixedMonthlyId: 'fx-1',
            fixed: { id: 'fx-1', name: 'Luz', month: '2026-06', status: 'pending' },
            reason: 'fixed_not_paid',
            payment: {
              id: 't1',
              concept: 'Luz',
              date: Timestamp.fromDate(new Date(2026, 5, 3)),
              amount: 230_000,
              linkedToFixed: false,
              linkedByOwner: false,
            },
          },
        ],
      },
    });
    render(<RecalculateBalancesButton />);
    openReview();

    expect(await screen.findByText(/figura sin pagar/)).toBeInTheDocument();
  });

  it('lista los pagos de fijos para revisar sin ofrecer borrarlos', async () => {
    const date = Timestamp.fromDate(new Date(2026, 5, 3));
    servePreview({
      audit: {
        ...noIssues,
        duplicatePayments: [
          {
            fixedMonthlyId: 'fx-1',
            fixed: { id: 'fx-1', name: 'Luz', month: '2026-06', status: 'paid' },
            payments: [
              {
                id: 't1',
                concept: 'Luz',
                date,
                amount: 230_000,
                linkedToFixed: true,
                linkedByOwner: false,
              },
              {
                id: 't2',
                concept: 'Luz',
                date,
                amount: 230_000,
                linkedToFixed: false,
                linkedByOwner: false,
              },
            ],
          },
        ],
      },
    });
    render(<RecalculateBalancesButton />);
    openReview();

    expect(await screen.findByText('Pagos de fijos para revisar')).toBeInTheDocument();
    expect(screen.getByText(/se pagó 2 veces/)).toBeInTheDocument();
    expect(screen.getByText(/el que reconoce el fijo/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Borrar/ })).not.toBeInTheDocument();
  });

  it('si no se puede revisar, lo dice bajo el botón', async () => {
    vi.mocked(previewRecalculation).mockRejectedValueOnce(new Error('Sin señal'));
    render(<RecalculateBalancesButton />);
    openReview();

    expect(await screen.findByText('No se pudo revisar: Sin señal')).toBeInTheDocument();
    expect(track).toHaveBeenCalledWith('recalculate_error', { step: 'preview' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

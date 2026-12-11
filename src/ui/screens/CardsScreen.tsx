import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useUserCollection } from '../hooks/useUserCollection';
import { useFixedMonthly } from '../hooks/useFixedMonthly';
import { useSessionStore } from '../../store/sessionStore';
import { useKeyedAsyncAction } from '../hooks/useKeyedAsyncAction';
import { CardForm } from './CardForm';
import { BackButton } from '../components/BackButton';
import { Pencil, Scale, Archive, Trash2, ChevronRight } from 'lucide-react';
import { ActionMenu } from '../components/ActionMenu';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal';
import { CuadrarSheet } from './cuadrar/CuadrarSheet';
import { CuadradaLabel } from './cuadrar/CuadradaLabel';
import { formatCop, formatForeignAmount } from '../../lib/currency';
import { cardAvailableCredit } from '../../domain/derived';
import { cardForeignDebtEntries } from '../../domain/foreignBalance';
import { entityHasMovements } from '../../domain/entityUsage';
import {
  cuotaMonthlyFor,
  hasLinkedCuota,
  isCuotaNotApplicable,
  isCuotaPaid,
} from '../../domain/debtCuota';
import { LINKED_CUOTA_UNDO_CONFIRM, NOT_APPLICABLE_CUOTA_PAY_CONFIRM } from './cuotaConfirmations';
import { archiveCard, deleteCard, subscribeCards } from '../../data/cardRepository';
import { subscribeTransactions } from '../../data/transactionRepository';
import { subscribeFixedTemplates } from '../../data/fixedTemplateRepository';
import { revertFixedPayment } from '../../data/fixedMonthlyRepository';
import { payLinkedCuota } from '../../data/cuotaService';
import { useUsdRateTable } from '../hooks/useUsdRateTable';
import { currentMonthKey, formatMonthLabel } from '../../lib/date';
import type { CreditCard, FixedObligationTemplate, Transaction } from '../../domain/types';

export function CardsScreen() {
  const uid = useSessionStore((s) => s.user?.uid);
  const navigate = useNavigate();
  const { items, loading } = useUserCollection<CreditCard>(subscribeCards);
  const { items: transactions } = useUserCollection<Transaction>(subscribeTransactions);
  const { items: templates } = useUserCollection<FixedObligationTemplate>(subscribeFixedTemplates);
  // Fijos del mes en curso: de ahí se deriva el estado de pago de la cuota ligada a cada tarjeta.
  const month = currentMonthKey();
  const monthLabel = formatMonthLabel(month);
  const { items: monthlyFixeds } = useFixedMonthly(month);
  const [editing, setEditing] = useState<CreditCard | null>(null);
  const [deleting, setDeleting] = useState<CreditCard | null>(null);
  // Cuadrar: la hoja elige la moneda (COP o divisa) de la deuda a cuadrar.
  const [reconciling, setReconciling] = useState<CreditCard | null>(null);
  const [creating, setCreating] = useState(false);
  const cuotaAction = useKeyedAsyncAction();
  const { table } = useUsdRateTable();

  const cards = items.filter((c) => !c.archived).sort((a, b) => a.sortOrder - b.sortOrder);

  // Pagar en 1 toque la cuota del mes ligada a la tarjeta (fijo "abono a deuda" que apunta a ella).
  // `cuotaAction` protege del doble toque POR TARJETA (dos toques = dos pagos) y guarda el error de
  // esa tarjeta; las demás siguen disponibles (sin conexión, un pago espera hasta que vuelve la red).
  function handlePayCuota(card: CreditCard) {
    if (!uid) return;
    const notApplicable = isCuotaNotApplicable(card.id, monthlyFixeds);
    if (notApplicable && !confirm(NOT_APPLICABLE_CUOTA_PAY_CONFIRM)) return;
    void cuotaAction.run(card.id, () => payLinkedCuota(uid, { kind: 'card', id: card.id }, month));
  }

  function handleUndoCuota(card: CreditCard) {
    const cuota = cuotaMonthlyFor(card.id, monthlyFixeds);
    if (!uid || !cuota) return;
    if (cuota.paidByLink && !confirm(LINKED_CUOTA_UNDO_CONFIRM)) return;
    void cuotaAction.run(card.id, () => revertFixedPayment(uid, cuota));
  }

  async function handleArchive(card: CreditCard) {
    if (!uid) return;
    if (!confirm(`¿Archivar la tarjeta "${card.name}"? Su histórico se conserva.`)) return;
    await archiveCard(uid, card.id);
  }

  // El borrado físico solo procede si la tarjeta NO tiene movimientos (§8.4).
  const deletingBlocked = deleting ? entityHasMovements(transactions, 'card', deleting.id) : false;

  async function handleDelete() {
    if (!uid || !deleting) return;
    await deleteCard(uid, deleting.id);
    setDeleting(null);
  }

  async function handleArchiveFromModal() {
    if (!uid || !deleting) return;
    await archiveCard(uid, deleting.id);
    setDeleting(null);
  }

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4 p-4 pb-24">
      <BackButton />
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-800">Tarjetas</h1>
        <button
          data-track="tarjeta_nueva"
          type="button"
          onClick={() => setCreating(true)}
          className="rounded-lg bg-slate-800 px-3 py-2 text-sm font-medium text-white"
        >
          + Nueva
        </button>
      </header>

      {loading && <p className="text-slate-400">Cargando…</p>}
      {!loading && cards.length === 0 && (
        <p className="text-slate-500">Aún no tienes tarjetas registradas.</p>
      )}

      <ul className="flex flex-col gap-3">
        {cards.map((card) => {
          const linked = hasLinkedCuota(card.id, templates);
          const cuotaPaid = isCuotaPaid(card.id, monthlyFixeds);
          const cuotaNotApplicable = isCuotaNotApplicable(card.id, monthlyFixeds);
          const foreignDebts = cardForeignDebtEntries(card); // deudas en divisa (una por moneda)
          const hasForeignDebt = foreignDebts.length > 0;
          return (
            <li key={card.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-start justify-between">
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => navigate(`/mas/tarjetas/${card.id}/movimientos`)}
                    className="block max-w-full truncate text-left font-semibold text-slate-800 hover:underline"
                  >
                    {card.name}
                  </button>
                  <CuadradaLabel kind="card" cuadradaAt={card.cuadradaAt} />
                </div>
                <ActionMenu
                  ariaLabel={`Acciones de ${card.name}`}
                  items={[
                    { label: 'Editar', icon: Pencil, onSelect: () => setEditing(card) },
                    {
                      label: 'Cuadrar',
                      icon: Scale,
                      onSelect: () => setReconciling(card),
                    },
                    { label: 'Archivar', icon: Archive, onSelect: () => handleArchive(card) },
                    {
                      label: 'Eliminar',
                      icon: Trash2,
                      onSelect: () => setDeleting(card),
                      danger: true,
                    },
                  ]}
                />
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div>
                  <dt className="text-xs text-slate-400">Cupo</dt>
                  <dd className="text-sm font-medium text-slate-800">
                    {formatCop(card.creditLimit)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-400">Deuda</dt>
                  {/* Tarjeta multimoneda: se listan las deudas por moneda. La COP en pesos y cada
                      divisa en su moneda (su COP se calcula en vivo con la tasa del día). */}
                  <dd className="text-sm font-medium text-red-600">{formatCop(card.cachedDebt)}</dd>
                  {foreignDebts.map((d) => (
                    <dd key={d.currency} className="text-sm font-medium text-red-600">
                      {formatForeignAmount(d.amount)} {d.currency}
                    </dd>
                  ))}
                </div>
                <div>
                  <dt className="text-xs text-slate-400">Disponible</dt>
                  {/* Aproximado: cupo (COP) − deuda COP − cada deuda en divisa a la tasa del día. */}
                  <dd className="text-sm font-semibold text-emerald-600">
                    {hasForeignDebt ? '≈ ' : ''}
                    {formatCop(cardAvailableCredit(card, table))}
                  </dd>
                </div>
              </dl>

              <button
                type="button"
                onClick={() => navigate(`/mas/tarjetas/${card.id}/movimientos`)}
                className="mt-3 flex w-full items-center justify-center gap-1 rounded-lg border border-slate-200 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                Ver movimientos <ChevronRight className="h-4 w-4" />
              </button>

              {/* Cuota del mes ligada a un fijo "abono a deuda" que apunta a esta tarjeta (§5.5). */}
              {linked && (
                <>
                  <div className="mt-3 flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                    <span className="text-xs text-slate-500">
                      Cuota de <span className="capitalize">{monthLabel}</span>
                    </span>
                    {cuotaPaid ? (
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                        Pagada
                      </span>
                    ) : cuotaNotApplicable ? (
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-400">
                        No aplica
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-700">
                        Pendiente
                      </span>
                    )}
                  </div>
                  {cuotaPaid ? (
                    <button
                      data-track="cuota_deshacer"
                      type="button"
                      onClick={() => handleUndoCuota(card)}
                      disabled={cuotaAction.isBusy(card.id)}
                      className="mt-2 w-full rounded-lg border border-slate-300 py-2 text-sm font-medium text-slate-600 disabled:opacity-50"
                    >
                      Deshacer pago de la cuota
                    </button>
                  ) : (
                    <button
                      data-track="cuota_pagar"
                      type="button"
                      onClick={() => handlePayCuota(card)}
                      disabled={cuotaAction.isBusy(card.id)}
                      className="mt-2 w-full rounded-lg bg-slate-800 py-2 text-sm font-medium text-white disabled:opacity-50"
                    >
                      Pagar cuota
                    </button>
                  )}
                  {cuotaAction.errorFor(card.id) && (
                    <p role="alert" className="mt-2 text-sm text-red-600">
                      No se pudo actualizar la cuota: {cuotaAction.errorFor(card.id)}
                    </p>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>

      <CardForm key={`create-${creating}`} open={creating} onClose={() => setCreating(false)} />
      <CardForm
        key={editing?.id ?? 'edit-none'}
        open={!!editing}
        card={editing}
        onClose={() => setEditing(null)}
      />
      <ConfirmDeleteModal
        open={!!deleting}
        itemLabel={deleting?.name ?? ''}
        itemKind="la tarjeta"
        blocked={deletingBlocked}
        onConfirm={() => void handleDelete()}
        onArchive={() => void handleArchiveFromModal()}
        onClose={() => setDeleting(null)}
      />
      <CuadrarSheet
        target={reconciling ? { kind: 'card', id: reconciling.id, name: reconciling.name } : null}
        onClose={() => setReconciling(null)}
      />
    </div>
  );
}

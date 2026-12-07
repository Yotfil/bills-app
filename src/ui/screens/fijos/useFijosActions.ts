import { useEffect, useState } from 'react';
import { useFixedSyncStore } from '../../../store/fixedSyncStore';
import { setBudgetManualPaid, setBudgetMonthOverride } from '../../../data/budgetRepository';
import {
  addFixedMonthlyFromTemplates,
  clearFixedMonthly,
  deleteFixedMonthly,
  generateFixedMonthly,
  linkFixedToTransaction,
  markFixedAllocated,
  markFixedPaidWithoutTransaction,
  payFixed,
  revertFixedPayment,
  updateMonthlyFromTemplate,
} from '../../../data/fixedMonthlyRepository';
import type { PayFixedInput } from '../../../data/PayFixedInput';
import type { FixedSyncSelection } from './FixedSyncModalProps';
import type { useFijosData } from './useFijosData';
import type { useFijosFilters } from './useFijosFilters';
import type { Budget, EntityRef, FixedObligationMonthly, Transaction } from '../../../domain/types';
import { splitForCleanup } from '../../../domain/fixed';
import { useToastStore } from '../../../store/toastStore';
import { describeError } from '../../../lib/firebaseError';
import { track } from '../../../data/usageTracker';

/**
 * Frase para las confirmaciones de limpieza: cuántos pagados se conservan (D11). No promete "su
 * movimiento": un fijo marcado "ya estaba pagado" está pagado sin movimiento.
 */
function keptPaidNote(count: number): string {
  if (count === 0) return '';
  if (count === 1) return ' El pagado se conserva.';
  return ` Los ${count} pagados se conservan.`;
}

// Lo que este hook necesita de las otras capas (Pick para no re-declarar tipos, DRY).
type FijosActionsDeps = Pick<
  ReturnType<typeof useFijosData>,
  'loading' | 'fijos' | 'unpaid' | 'syncDiff' | 'syncReady' | 'hasSyncChanges'
> &
  Pick<ReturnType<typeof useFijosFilters>, 'selectedFijos' | 'clearSelection'> & {
    uid: string | undefined;
    month: string;
  };

/**
 * Capa de ACCIONES de la pantalla de Fijos (§8.3): estado de los modales (pagar/destinar/editar
 * tope), el banner de sincronización plantilla→mes y todos los handlers que escriben en Firestore.
 * Los datos y la selección llegan de `useFijosData` / `useFijosFilters`; aquí solo se orquesta.
 */
export function useFijosActions(deps: FijosActionsDeps) {
  const {
    uid,
    month,
    loading,
    fijos,
    unpaid,
    syncDiff,
    syncReady,
    hasSyncChanges,
    selectedFijos,
    clearSelection,
  } = deps;

  const [paying, setPaying] = useState<FixedObligationMonthly | null>(null);
  const [allocating, setAllocating] = useState<FixedObligationMonthly | null>(null);
  // "Ya lo anoté" (D2): fijo que se está enlazando con un movimiento ya anotado.
  const [linking, setLinking] = useState<FixedObligationMonthly | null>(null);
  // Presupuesto cuyo tope de ESTE mes se está editando (override por mes). El tope vive en el `Budget`.
  const [editingBudgetCap, setEditingBudgetCap] = useState<Budget | null>(null);
  const [generating, setGenerating] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);

  const showToast = useToastStore((s) => s.show);

  // Descarte del banner de sincronización, por mes (persistido en localStorage).
  const dismissed = useFixedSyncStore((s) => !!s.dismissedMonths[month]);
  const dismissSync = useFixedSyncStore((s) => s.dismiss);
  const undismissSync = useFixedSyncStore((s) => s.undismiss);

  // Si el mes quedó sin cambios, se "reabre" el banner para que cambios nuevos se vuelvan a mostrar.
  // Solo con los datos cargados (`syncReady`): mientras cargan no hay diff, y tomarlo por "sin
  // cambios" borraría el descarte guardado en cada recarga o cambio de mes.
  useEffect(() => {
    if (syncReady && !hasSyncChanges && dismissed) undismissSync(month);
  }, [syncReady, hasSyncChanges, dismissed, month, undismissSync]);

  async function handleBulkMarkPaid() {
    if (!uid) return;
    const targets = selectedFijos.filter((f) => f.status !== 'paid');
    if (targets.length === 0) {
      clearSelection();
      return;
    }
    if (
      !confirm(
        `¿Marcar ${targets.length} fijo(s) como pagados, sin crear movimientos ni tocar saldos?`,
      )
    ) {
      return;
    }
    await Promise.all(targets.map((f) => markFixedPaidWithoutTransaction(uid, f.id)));
    track('fijo_paid_no_txn', { count: targets.length });
    clearSelection();
  }

  // Eliminar por selección: solo los NO pagados; los pagados se conservan (D11).
  async function handleBulkDelete() {
    if (!uid || selectedFijos.length === 0) return;
    const { removable, keptPaid } = splitForCleanup(selectedFijos);
    if (removable.length === 0) {
      showToast(
        keptPaid.length === 1
          ? 'Ese fijo está pagado y se conserva. Para quitarlo, primero deshaz su pago.'
          : `Esos ${keptPaid.length} fijos están pagados y se conservan. Para quitar uno, primero deshaz su pago.`,
      );
      clearSelection();
      return;
    }
    const question =
      removable.length === 1
        ? '¿Eliminar 1 fijo de este mes?'
        : `¿Eliminar ${removable.length} fijos de este mes?`;
    if (!confirm(`${question} No se puede deshacer.${keptPaidNote(keptPaid.length)}`)) {
      return;
    }
    await Promise.all(removable.map((f) => deleteFixedMonthly(uid, f)));
    clearSelection();
  }

  async function handleMarkAllPaid() {
    if (!uid || unpaid.length === 0) return;
    if (
      !confirm(`¿Marcar ${unpaid.length} fijos como pagados, sin crear movimientos ni tocar saldos?`)
    ) {
      return;
    }
    await Promise.all(unpaid.map((f) => markFixedPaidWithoutTransaction(uid, f.id)));
    track('fijo_paid_no_txn', { count: unpaid.length });
  }

  // Vaciar el mes: borra los fijos NO pagados del mes; los pagados se conservan (D11). No toca
  // presupuestos ni la plantilla. Mientras carga el mes no hace nada: al cambiar de mes, `fijos`
  // sigue trayendo los del anterior y la confirmación contaría fijos que no son de este mes.
  async function handleClearMonth() {
    if (!uid || loading || fijos.length === 0) return;
    const { removable, keptPaid } = splitForCleanup(fijos);
    if (removable.length === 0) {
      showToast('Todos los fijos del mes están pagados: se conservan.');
      return;
    }
    const removedText =
      removable.length === 1
        ? 'Se elimina 1 fijo sin pagar'
        : `Se eliminan ${removable.length} fijos sin pagar`;
    if (
      !confirm(
        `¿Vaciar este mes? ${removedText}.${keptPaidNote(keptPaid.length)} La plantilla y los presupuestos no se tocan.`,
      )
    ) {
      return;
    }
    await clearFixedMonthly(uid, month);
  }

  // Generar el mes necesita conexión (Etapa 2, PR 3): sin señal se avisa en vez de fallar en silencio.
  async function handleGenerate() {
    if (!uid) return;
    setGenerating(true);
    try {
      await generateFixedMonthly(uid, month);
    } catch (err) {
      showToast(`No se pudo generar el mes: ${describeError(err)}`, { tone: 'error' });
    } finally {
      setGenerating(false);
    }
  }

  async function handlePay(input: PayFixedInput) {
    if (!uid || !paying) return;
    await payFixed(uid, paying, input);
  }

  // "Ya lo anoté" (D2): el fijo queda pagado con el movimiento que el dueño ya anotó, sin crear otro.
  async function handleLink(txn: Transaction) {
    if (!uid || !linking) return;
    await linkFixedToTransaction(uid, linking, txn);
    track('fijo_link');
  }

  // Destinar eligiendo la cuenta de la que se reserva (§5.2): fija el medio y marca 'allocated'.
  async function handleAllocate(account: EntityRef) {
    if (!uid || !allocating) return;
    await markFixedAllocated(uid, allocating.id, account);
  }

  // Editar el tope de un presupuesto para ESTE mes (override): no toca la base ni otros meses.
  async function handleEditBudgetCap(amount: number) {
    if (!uid || !editingBudgetCap) return;
    await setBudgetMonthOverride(uid, editingBudgetCap.id, month, amount);
  }

  async function handleBudgetMarkPaid(budget: Budget) {
    if (!uid) return;
    await setBudgetManualPaid(uid, budget.id, month, true);
  }
  async function handleBudgetUndoPaid(budget: Budget) {
    if (!uid) return;
    await setBudgetManualPaid(uid, budget.id, month, false);
  }

  // Aplica solo lo que el usuario marcó en el modal de sincronización (§5.10). Agregar va primero y
  // solo: necesita conexión (Etapa 2, PR 3). Si falla sin señal, no se aplica nada a medias y el modal
  // muestra el error.
  async function handleApplySync(sel: FixedSyncSelection) {
    if (!uid) return;
    const addTemplates = syncDiff.toAdd.filter((t) => sel.add.has(t.id));
    if (addTemplates.length) await addFixedMonthlyFromTemplates(uid, month, addTemplates);
    await Promise.all([
      ...syncDiff.toUpdate
        .filter((c) => sel.update.has(c.fixed.id))
        .map((c) => updateMonthlyFromTemplate(uid, c.fixed.id, c.template)),
      ...syncDiff.toRemove
        .filter((f) => sel.remove.has(f.id))
        .map((f) => deleteFixedMonthly(uid, f)),
    ]);
  }

  async function handleRevert(fixed: FixedObligationMonthly) {
    if (!uid) return;
    // Un fijo enlazado con "Ya lo anoté" conserva el movimiento: es del dueño (D2).
    const msg = fixed.paidByLink
      ? '¿Deshacer? El fijo vuelve a pendiente y el movimiento que anotaste se conserva (solo deja de estar enlazado).'
      : fixed.transactionId
        ? '¿Deshacer el pago? Se eliminará el movimiento y el dinero volverá a la cuenta de origen.'
        : '¿Deshacer? Volverá a pendiente (no hubo movimiento, no se devuelve dinero).';
    if (!confirm(msg)) return;
    await revertFixedPayment(uid, fixed);
  }

  return {
    paying,
    setPaying,
    handlePay,
    linking,
    setLinking,
    handleLink,
    allocating,
    setAllocating,
    handleAllocate,
    editingBudgetCap,
    setEditingBudgetCap,
    handleEditBudgetCap,
    handleBudgetMarkPaid,
    handleBudgetUndoPaid,
    generating,
    handleGenerate,
    handleClearMonth,
    handleMarkAllPaid,
    handleBulkMarkPaid,
    handleBulkDelete,
    syncOpen,
    setSyncOpen,
    dismissed,
    dismissSync,
    handleApplySync,
    handleRevert,
  };
}

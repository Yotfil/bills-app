import { useEffect, useState } from 'react';
import { useFixedSyncStore } from '../../../store/fixedSyncStore';
import {
  addFixedMonthlyFromTemplates,
  deleteFixedMonthly,
  generateFixedMonthly,
  linkFixedToTransaction,
  markFixedApplicable,
  markFixedNotApplicable,
  payFixed,
  revertFixedPayment,
  updateMonthlyFromTemplate,
} from '../../../data/fixedMonthlyRepository';
import type { PayFixedInput } from '../../../data/PayFixedInput';
import type { FixedSyncSelection } from '../fijos/FixedSyncModalProps';
import type { useMesFijosData } from './useMesFijosData';
import type { FixedObligationMonthly, Transaction } from '../../../domain/types';
import { isUnpaidFixed } from '../../../domain/mesFixeds';
import { useToastStore } from '../../../store/toastStore';
import { describeError } from '../../../lib/firebaseError';
import { describeFixedDeleteError } from '../fijos/fixedDeleteError';
import { track } from '../../../data/usageTracker';

// Lo que este hook necesita de la capa de datos (Pick para no re-declarar tipos, DRY).
type MesFijosActionsDeps = Pick<
  ReturnType<typeof useMesFijosData>,
  'loading' | 'fijos' | 'syncDiff' | 'syncReady' | 'hasSyncChanges'
> & {
  uid: string | undefined;
  month: string;
};

/** Pregunta de "Deshacer pago" según cómo se pagó el fijo. */
function revertQuestion(fixed: FixedObligationMonthly): string {
  // Un fijo enlazado con "Ya lo anoté" conserva el movimiento: es del dueño (D2).
  if (fixed.paidByLink) {
    return '¿Deshacer? El fijo vuelve a pendiente y el movimiento que anotaste se conserva (solo deja de estar enlazado).';
  }
  if (fixed.transactionId) {
    return '¿Deshacer el pago? Se eliminará el movimiento y el dinero volverá a la cuenta de origen.';
  }
  return '¿Deshacer? Volverá a pendiente (no hubo movimiento, no se devuelve dinero).';
}

/**
 * Capa de ACCIONES de la vista Fijos de Mes (§8.3): la hoja de acciones de un fijo (D21), los modales
 * (pagar, enlazar), el aviso de sincronización con la plantilla y los handlers que escriben en Firestore.
 * Los datos llegan de `useMesFijosData`; aquí solo se orquesta.
 */
export function useMesFijosActions(deps: MesFijosActionsDeps) {
  const { uid, month, loading, fijos, syncDiff, syncReady, hasSyncChanges } = deps;

  // Fijo cuya hoja de acciones está abierta (al tocarlo en la lista). Se guarda su id y no el objeto:
  // la hoja muestra el fijo de los datos vivos, así no ofrece "Pagar" sobre una copia vieja si el
  // auto-pago u otro dispositivo lo pagó mientras estaba abierta.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = fijos.find((f) => f.id === selectedId) ?? null;
  // Si el fijo ya no está en el mes (otro dispositivo lo quitó), la hoja se cierra de verdad: sin esto
  // el id quedaría guardado y la hoja se reabriría sola si el fijo vuelve con la sincronización. Es un
  // ajuste de estado durante el render (el patrón que recomienda React en vez de un efecto).
  if (selectedId && !loading && !selected) setSelectedId(null);
  const [paying, setPaying] = useState<FixedObligationMonthly | null>(null);
  // "Ya lo anoté" (D2): fijo que se está enlazando con un movimiento ya anotado.
  const [linking, setLinking] = useState<FixedObligationMonthly | null>(null);
  const [generating, setGenerating] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);

  const showToast = useToastStore((s) => s.show);

  // Descarte del aviso de sincronización, por mes (persistido en localStorage).
  const dismissed = useFixedSyncStore((s) => !!s.dismissedMonths[month]);
  const dismissSync = useFixedSyncStore((s) => s.dismiss);
  const undismissSync = useFixedSyncStore((s) => s.undismiss);

  // Si el mes quedó sin cambios, se "reabre" el aviso para que cambios nuevos se vuelvan a mostrar.
  // Solo con los datos cargados (`syncReady`): mientras cargan no hay diff, y tomarlo por "sin
  // cambios" borraría el descarte guardado en cada recarga o cambio de mes.
  useEffect(() => {
    if (syncReady && !hasSyncChanges && dismissed) undismissSync(month);
  }, [syncReady, hasSyncChanges, dismissed, month, undismissSync]);

  // De la hoja a un modal: se cierra la hoja y se abre el modal con ese fijo.
  function openPay(fixed: FixedObligationMonthly) {
    setSelectedId(null);
    setPaying(fixed);
  }
  function openLink(fixed: FixedObligationMonthly) {
    setSelectedId(null);
    setLinking(fixed);
  }

  /**
   * Una acción de la hoja que escribe sin modal de por medio: cierra la hoja y, si la escritura falla,
   * lo avisa (si no, fallaría en silencio y la fila simplemente no cambiaría).
   */
  async function runSheetAction(
    write: (uid: string) => Promise<void>,
    describeFailure: (err: unknown) => string,
  ) {
    if (!uid) return;
    setSelectedId(null);
    try {
      await write(uid);
    } catch (err) {
      showToast(describeFailure(err), { tone: 'error' });
    }
  }
  const saveFailure = (err: unknown) => `No se pudo guardar el cambio: ${describeError(err)}`;

  // "Este mes no aplica" (D12) y su contrario.
  const handleNotApplicable = (fixed: FixedObligationMonthly) =>
    runSheetAction((uid) => markFixedNotApplicable(uid, fixed.id), saveFailure);
  const handleApplicable = (fixed: FixedObligationMonthly) =>
    runSheetAction((uid) => markFixedApplicable(uid, fixed.id), saveFailure);

  async function handleRevert(fixed: FixedObligationMonthly) {
    if (!confirm(revertQuestion(fixed))) return;
    await runSheetAction(
      (uid) => revertFixedPayment(uid, fixed),
      (err) => `No se pudo deshacer el pago: ${describeError(err)}`,
    );
  }

  // "Eliminar del mes" (D21): quita el fijo SOLO de este mes; sus fijos configurados no cambian, así
  // que el mes siguiente vuelve a generarse. Un pagado no se elimina (D11): la hoja no lo ofrece.
  async function handleDelete(fixed: FixedObligationMonthly) {
    const question = `¿Eliminar «${fixed.name}» de este mes? Solo sale de este mes: tus fijos configurados no cambian. No se puede deshacer.`;
    if (!confirm(question)) return;
    await runSheetAction(
      (uid) => deleteFixedMonthly(uid, fixed),
      (err) => `No se pudo eliminar: ${describeFixedDeleteError(err)}`,
    );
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
    // El modal guarda el fijo con que se abrió. Antes de pagar se mira la copia viva: si el auto-pago u
    // otro dispositivo ya lo pagó (o lo quitó del mes) mientras el modal estaba abierto, pagarlo otra vez
    // crearía un segundo movimiento. El modal muestra este aviso.
    const live = fijos.find((f) => f.id === paying.id);
    if (!live || !isUnpaidFixed(live)) {
      throw new Error(
        'Este fijo ya no está pendiente: se pagó o cambió mientras lo tenías abierto.',
      );
    }
    await payFixed(uid, live, input);
  }

  // "Ya lo anoté" (D2): el fijo queda pagado con el movimiento que el dueño ya anotó, sin crear otro.
  async function handleLink(txn: Transaction) {
    if (!uid || !linking) return;
    await linkFixedToTransaction(uid, linking, txn);
    track('fijo_link');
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
        .map((f) =>
          // El modal muestra el mensaje del error: que diga qué pasó, no el genérico de permisos.
          deleteFixedMonthly(uid, f).catch((err: unknown) => {
            throw new Error(describeFixedDeleteError(err));
          }),
        ),
    ]);
  }

  return {
    selected,
    openSheet: (fixed: FixedObligationMonthly) => setSelectedId(fixed.id),
    closeSheet: () => setSelectedId(null),
    openPay,
    openLink,
    paying,
    setPaying,
    handlePay,
    linking,
    setLinking,
    handleLink,
    handleNotApplicable,
    handleApplicable,
    handleRevert,
    handleDelete,
    generating,
    handleGenerate,
    syncOpen,
    setSyncOpen,
    dismissed,
    dismissSync,
    handleApplySync,
  };
}

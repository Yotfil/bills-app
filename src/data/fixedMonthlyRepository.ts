// Instancia mensual de obligaciones fijas (CLAUDE.md §5.2, §5.3, §5.10). La escritura de
// movimientos (al pagar) pasa SIEMPRE por transactionService (efectos atómicos en saldos).
import {
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
  type WithFieldValue,
  type WriteBatch,
} from 'firebase/firestore';
import {
  accountsCol,
  CURRENT_SCHEMA_VERSION,
  fixedMonthlyCol,
  fixedTemplatesCol,
  loansCol,
  transactionsCol,
} from './collections';
import { hardDelete, listAll } from './crud';
import { addTransactionToWriter, deleteTransaction } from './transactionService';
import { fixedMonthlyDocId, generateMonthlyFixeds } from '../domain/rollover';
import { buildTransactionFromFixed, splitForCleanup } from '../domain/fixed';
import { fromDateInputValue, nowTimestamp } from '../lib/date';
import {
  autoPayDateInput,
  autoPayDebtTarget,
  autoPaySkipReason,
  isAutoPayDue,
  type AutoPayOutcome,
} from '../domain/autoPay';
import { fixedPaymentAccountError, isPesoAccount } from '../domain/accountCurrency';
import { fixedLinkError } from '../domain/fixedLinkCandidates';
import { suggestedFinanceCost } from '../domain/loanCost';
import type { PayFixedInput } from './PayFixedInput';
import type { AutoPayFixedOptions } from './AutoPayFixedOptions';
import type {
  Account,
  EntityRef,
  FixedObligationMonthly,
  FixedObligationTemplate,
  Transaction,
} from '../domain/types';

export type { PayFixedInput } from './PayFixedInput';
export type { AutoPayFixedOptions } from './AutoPayFixedOptions';

/** Ref sin converter para actualizar campos sueltos con FieldValue. */
function rawDoc(uid: string, id: string): DocumentReference {
  return doc(fixedMonthlyCol(uid), id) as unknown as DocumentReference;
}

/** Se suscribe a los fijos de un mes 'YYYY-MM' en tiempo real (§8.3). */
export function subscribeFixedMonthly(
  uid: string,
  month: string,
  onChange: (items: FixedObligationMonthly[]) => void,
): () => void {
  const q = query(fixedMonthlyCol(uid), where('month', '==', month));
  return onSnapshot(q, (snap) => onChange(snap.docs.map((d) => d.data())));
}

/**
 * Se suscribe a TODOS los fijos en estado 'allocated' (destinados sin pagar), de cualquier mes.
 * Alimenta el "reservado" de las cuentas y el disponible real (§5.1, §5.2): lo destinado y aún no
 * pagado está apartado sin importar el mes, así destinar un mes futuro baja el disponible ya.
 */
export function subscribeAllocatedFixeds(
  uid: string,
  onChange: (items: FixedObligationMonthly[]) => void,
): () => void {
  const q = query(fixedMonthlyCol(uid), where('status', '==', 'allocated'));
  return onSnapshot(q, (snap) => onChange(snap.docs.map((d) => d.data())));
}

/** Lee de una sola vez los fijos de un mes (sin suscripción). Útil en orquestaciones. */
export async function listFixedMonthlyForMonth(
  uid: string,
  month: string,
): Promise<FixedObligationMonthly[]> {
  const snap = await getDocs(query(fixedMonthlyCol(uid), where('month', '==', month)));
  return snap.docs.map((d) => d.data());
}

/**
 * Sincroniza SOLO el monto de los fijos del mes (no pagados) de una plantilla, sin tocar el
 * resto del snapshot (medio de pago, categoría…). Lo usa el vínculo crédito↔cuota cuando cambia
 * el valor de la cuota (§5.6). Devuelve cuántos actualizó.
 *
 * Todas las instancias cambian en UN batch (no una a una): sin actualizaciones parciales si algo
 * falla a mitad. Si el caller pasa su propio `batch`, las escrituras se suman a él SIN commitear
 * (el caller decide qué más entra en ese commit atómico, p.ej. la plantilla en syncCuotaFromLoan).
 */
export async function syncMonthlyAmount(
  uid: string,
  templateId: string,
  month: string,
  amount: number,
  batch?: WriteBatch,
): Promise<number> {
  const snap = await getDocs(query(fixedMonthlyCol(uid), where('month', '==', month)));
  const targets = snap.docs.filter(
    (d) => d.data().templateId === templateId && d.data().status !== 'paid',
  );
  const writer = batch ?? writeBatch(fixedMonthlyCol(uid).firestore);
  for (const d of targets) {
    writer.update(rawDoc(uid, d.id), { budgetedAmount: amount, updatedAt: serverTimestamp() });
  }
  if (!batch) await writer.commit();
  return targets.length;
}

/**
 * Crea en el mes los fijos de las plantillas que aún no lo tienen, SIN duplicar nunca (Etapa 2, PR 3,
 * causa 3). Devuelve cuántos creó.
 * - Lee el mes del SERVIDOR (no de la caché) para ver lo que otro dispositivo ya generó, también lo
 *   generado con ids aleatorios por la versión anterior de la app: por eso se compara por plantilla.
 * - Cada fijo nuevo usa el id determinista `{mes}_{plantilla}` y se crea dentro de una transacción
 *   que comprueba que no exista. Si dos dispositivos generan a la vez, la transacción del segundo se
 *   reintenta, ve el fijo del primero y no lo crea. Nunca se escribe sobre un id que ya existe:
 *   pisaría un fijo pagado con uno pendiente (y las reglas lo permitirían).
 * - Necesita conexión (lectura al servidor y transacción): sin red lanza, y quien llama reintenta al
 *   volver la señal. Pagar a mano sigue funcionando sin red.
 */
async function createMissingMonthlyFixeds(
  uid: string,
  month: string,
  templates: FixedObligationTemplate[],
): Promise<number> {
  const col = fixedMonthlyCol(uid);
  const existing = await getDocsFromServer(query(col, where('month', '==', month)));
  const existingTemplateIds = existing.docs.map((d) => d.data().templateId);
  const drafts = generateMonthlyFixeds(templates, month, existingTemplateIds);
  if (drafts.length === 0) return 0;

  return runTransaction(col.firestore, async (tx) => {
    const refs = drafts.map((draft) => doc(col, fixedMonthlyDocId(month, draft.templateId)));
    const snaps = await Promise.all(refs.map((ref) => tx.get(ref))); // lecturas antes de escribir
    let created = 0;
    drafts.forEach((draft, i) => {
      if (snaps[i]!.exists()) return;
      const payload = {
        ...draft,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      } as unknown as WithFieldValue<FixedObligationMonthly>;
      tx.set(refs[i]!, payload);
      created += 1;
    });
    return created;
  });
}

/** Genera los fijos del mes desde la plantilla, sin duplicar los ya existentes (§5.10). */
export async function generateFixedMonthly(uid: string, month: string): Promise<number> {
  const templates = await listAll(fixedTemplatesCol(uid));
  return createMissingMonthlyFixeds(uid, month, templates);
}

/**
 * Agrega al mes los fijos de las plantillas dadas (sincronización plantilla→mes, §5.10). Se usa
 * cuando se crearon plantillas DESPUÉS de generar el mes y el usuario decide sumarlas. Las que ya
 * tienen su fijo en el mes no se repiten. Devuelve cuántos creó.
 */
export async function addFixedMonthlyFromTemplates(
  uid: string,
  month: string,
  templates: FixedObligationTemplate[],
): Promise<number> {
  return createMissingMonthlyFixeds(uid, month, templates);
}

/**
 * Reescribe el snapshot de UN fijo del mes con los valores actuales de su plantilla (§5.2): nombre,
 * monto, categoría, tipo, deuda destino y medio por defecto. Lo usa la sincronización plantilla→mes
 * al "Actualizar" un fijo desfasado. No valida estado: la UI solo lo ofrece para fijos no pagados.
 */
export async function updateMonthlyFromTemplate(
  uid: string,
  fixedId: string,
  template: FixedObligationTemplate,
): Promise<void> {
  await updateDoc(rawDoc(uid, fixedId), {
    name: template.name,
    budgetedAmount: template.budgetedAmount,
    categoryId: template.categoryId,
    payKind: template.payKind,
    debtTargetId: template.debtTargetId,
    consumesBudget: template.consumesBudget ?? false,
    autoPayDay: template.autoPayDay ?? null,
    paymentMethod: template.defaultPaymentMethod,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Pendiente → Destinado (§5.2): NO mueve el saldo; el reservado de la cuenta es derivado de
 * los fijos en 'allocated'. Solo cambia el estado. Opcionalmente fija de qué CUENTA se reserva
 * ese mes (§5.2: "el usuario puede cambiar de qué cuenta sale ese mes"): al destinar se elige la
 * fuente, así el reservado baja el disponible de la cuenta correcta.
 */
export async function markFixedAllocated(
  uid: string,
  id: string,
  account?: EntityRef,
): Promise<void> {
  await updateDoc(rawDoc(uid, id), {
    status: 'allocated',
    allocatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...(account ? { paymentMethod: account } : {}),
  });
}

/**
 * "Este mes no aplica" (D12, Etapa 2, PR 5): el fijo no se cobra este mes (o lo pagó otra persona). Sale
 * de pendientes sin tocar saldos ni contar como pagado, y el auto-pago no lo toca. El estado queda en
 * 'pending' (las reglas solo admiten tres estados): si estaba destinado, vuelve a pendiente y libera su
 * reserva (el reservado cuenta los destinados). Solo para fijos sin pagar: sobre uno ya pagado no hace
 * nada.
 */
export async function markFixedNotApplicable(uid: string, id: string): Promise<void> {
  // Se relee antes de escribir (sin red: de la caché): la pantalla pudo quedarse con una copia vieja y
  // el auto-pago u otro dispositivo ya lo pagó. Volverlo a 'pending' a ciegas dejaría su movimiento
  // suelto, y pagarlo después crearía otro.
  const snap = await getDoc(doc(fixedMonthlyCol(uid), id));
  if (!snap.exists() || snap.data().status === 'paid') return;
  await updateDoc(rawDoc(uid, id), {
    notApplicable: true,
    status: 'pending',
    allocatedAt: null,
    updatedAt: serverTimestamp(),
  });
}

/** Deshace "Este mes no aplica": el fijo vuelve a estar pendiente. */
export async function markFixedApplicable(uid: string, id: string): Promise<void> {
  await updateDoc(rawDoc(uid, id), { notApplicable: false, updatedAt: serverTimestamp() });
}

/** Deshacer un destinado (Destinado → Pendiente) antes de pagar: libera el reservado. */
export async function markFixedPending(uid: string, id: string): Promise<void> {
  await updateDoc(rawDoc(uid, id), {
    status: 'pending',
    allocatedAt: null,
    updatedAt: serverTimestamp(),
  });
}

// Campos que se copian de la plantilla al snapshot mensual. El medio de pago es opcional: el del mes
// lo puede haber cambiado el dueño al destinar (§5.2) y solo se pisa si se manda a propósito.
type MonthlySnapshot = Pick<
  FixedObligationMonthly,
  | 'name'
  | 'budgetedAmount'
  | 'categoryId'
  | 'payKind'
  | 'debtTargetId'
  | 'consumesBudget'
  | 'autoPayDay'
> &
  Partial<Pick<FixedObligationMonthly, 'paymentMethod'>>;

/**
 * Propaga un cambio de la plantilla a los fijos de ESE mes que aún NO están pagados (§5.2):
 * actualiza sus snapshots (nombre, monto, categoría, medio…). Los pagados conservan su
 * registro histórico. Devuelve cuántos actualizó.
 */
export async function syncMonthlyToTemplate(
  uid: string,
  templateId: string,
  month: string,
  snapshot: MonthlySnapshot,
): Promise<number> {
  const snap = await getDocs(query(fixedMonthlyCol(uid), where('month', '==', month)));
  const targets = snap.docs.filter(
    (d) => d.data().templateId === templateId && d.data().status !== 'paid',
  );
  // Un batch: todos los snapshots del mes se actualizan juntos o ninguno.
  const batch = writeBatch(fixedMonthlyCol(uid).firestore);
  for (const d of targets) {
    batch.update(rawDoc(uid, d.id), { ...snapshot, updatedAt: serverTimestamp() });
  }
  await batch.commit();
  return targets.length;
}

/**
 * Destinado/Pendiente → Pagado (§5.2, §5.3): crea la transacción real (que baja el saldo) y
 * enlaza el fijo con ella. Guarda el monto real y el medio usado.
 *
 * Movimiento + marca de pagado van en UN batch atómico: entran juntos o no entra nada. Antes
 * eran dos escrituras separadas y un fallo entre ambas dejaba un movimiento huérfano sin enlace
 * en el fijo (el fijo seguía "pendiente" con el gasto ya descontado del saldo).
 *
 * Etapa 2, PR 3: si sale de una cuenta, la cuenta debe existir y ser en pesos (los fijos y las deudas
 * son en pesos). Cubre "Pagar el fijo" y "Pagar cuota". La cuenta se lee primero de la caché local
 * (`readPaymentAccount`): pagar a mano no espera al servidor y sigue funcionando sin señal.
 */
export async function payFixed(
  uid: string,
  fixed: FixedObligationMonthly,
  input: PayFixedInput,
): Promise<void> {
  if (input.paymentMethod.kind === 'account') {
    const account = await readPaymentAccount(uid, input.paymentMethod.id);
    const accountError = account === undefined ? null : fixedPaymentAccountError(account);
    if (accountError) throw new Error(accountError);
  }
  const draft = buildTransactionFromFixed(fixed, {
    amount: input.amount,
    // Fecha REAL del pago (hoy): así el Registro/caja muestra cuándo se pagó. La pertenencia al mes
    // del fijo para el presupuesto la lleva `periodMonth` (lo pone buildTransactionFromFixed), no la
    // fecha — así pagar hoy un fijo de Julio consume el presupuesto de Julio sin mentir la fecha.
    date: nowTimestamp(),
    paymentMethod: input.paymentMethod,
    debtTarget: input.debtTarget ?? null,
    financeCost: input.financeCost ?? null, // intereses y seguro de la cuota de un crédito (D1)
  });

  const batch = writeBatch(fixedMonthlyCol(uid).firestore);
  const transactionId = addTransactionToWriter(batch, uid, draft);
  batch.update(
    rawDoc(uid, fixed.id),
    paidFields(input.paymentMethod, input.amount, transactionId, false),
  );
  await batch.commit(); // sin red se encola igual que un movimiento manual
}

/**
 * La cuenta desde la que se paga un fijo: de la caché local (instantáneo, también sin red; el watcher
 * del auto-pago mantiene las cuentas suscritas en toda la app) y del servidor solo si no está en
 * caché. null = la cuenta no existe. undefined = no se pudo leer (sin red y sin caché): el pago sigue,
 * porque las pantallas ya solo ofrecen cuentas en pesos, y no debe bloquearse sin señal.
 */
async function readPaymentAccount(uid: string, id: string): Promise<Account | null | undefined> {
  const ref = doc(accountsCol(uid), id);
  try {
    const cached = await getDocFromCache(ref);
    return cached.exists() ? cached.data() : null;
  } catch {
    // No está en la caché: se pregunta al servidor.
  }
  try {
    const fresh = await getDoc(ref);
    return fresh.exists() ? fresh.data() : null;
  } catch {
    return undefined;
  }
}

/** Campos que marcan un fijo como pagado con su movimiento (§5.3). */
function paidFields(
  paymentMethod: EntityRef,
  amount: number,
  transactionId: string,
  auto: boolean,
): Record<string, unknown> {
  return {
    status: 'paid',
    paymentMethod,
    paidAmount: amount, // monto REAL pagado (§5.3): puede diferir del presupuestado
    transactionId,
    paidAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    // Pagado por la app (no enlazado, D2) y, si estaba marcado "no aplica", al final sí aplicó (D12).
    paidByLink: false,
    notApplicable: false,
    // Auto-registro: marca el mes como ya auto-pagado (guard que persiste tras "Deshacer pago").
    ...(auto ? { autoPaidAt: serverTimestamp() } : {}),
  };
}

/** Ref sin converter de un movimiento, para actualizar su enlace al fijo. */
function rawTransactionDoc(uid: string, id: string): DocumentReference {
  return doc(transactionsCol(uid), id) as unknown as DocumentReference;
}

/**
 * "Ya lo anoté" (D2, Etapa 2, PR 5): enlaza el fijo con un movimiento que el dueño YA anotó a mano. El
 * fijo queda pagado con ese movimiento (su monto y su medio) y el movimiento queda enlazado al fijo
 * (`fixedMonthlyId`), en un solo lote. No crea otro movimiento ni toca saldos: el movimiento ya los movió
 * al anotarse. Reemplaza a "Ya estaba pagado (sin movimiento)", que dejaba el fijo pagado sin respaldo y
 * el gasto anotado contando aparte. `paidByLink` hace que "Deshacer pago" lo desenlace sin borrarlo.
 * - El movimiento toma el MES del fijo (`periodMonth`), como al pagarlo desde la app: el arriendo de
 *   enero pagado el 30 de diciembre consume el presupuesto de enero.
 * - Si el fijo tiene día de cobro, queda la marca de ya auto-pagado (`autoPaidAt`): si después se
 *   desenlaza o se borra el movimiento, el auto-pago no lo vuelve a pagar (contaría doble con el
 *   movimiento del dueño). Es la misma regla de "Deshacer pago" tras un auto-pago.
 * - Rechaza con aviso un fijo ya pagado, un movimiento ya enlazado o uno que salió de una cuenta en
 *   divisa (los fijos se pagan en pesos, §5.1).
 */
export async function linkFixedToTransaction(
  uid: string,
  fixed: FixedObligationMonthly,
  txn: Transaction,
): Promise<void> {
  // Se decide con copias recién leídas (sin red: de la caché), no con las del modal (ver
  // `fixedLinkError`): el fijo pudo pagarse o el movimiento enlazarse mientras estaba abierto.
  const [fixedSnap, txnSnap] = await Promise.all([
    getDoc(doc(fixedMonthlyCol(uid), fixed.id)),
    getDoc(doc(transactionsCol(uid), txn.id)),
  ]);
  const currentFixed = fixedSnap.exists() ? fixedSnap.data() : null;
  const currentTxn = txnSnap.exists() ? txnSnap.data() : null;
  const source = currentTxn?.source ?? null;
  const sourceAccount =
    source?.kind === 'account' ? ((await readPaymentAccount(uid, source.id)) ?? null) : null;
  const linkError = fixedLinkError(currentFixed, currentTxn, sourceAccount);
  if (linkError || !currentFixed || !currentTxn) {
    throw new Error(linkError ?? 'No se pudo enlazar el fijo.');
  }

  const batch = writeBatch(fixedMonthlyCol(uid).firestore);
  const hasAutoPay = currentFixed.autoPayDay != null;
  batch.update(rawDoc(uid, fixed.id), {
    ...paidFields(source ?? currentFixed.paymentMethod, currentTxn.amount, txn.id, hasAutoPay),
    paidByLink: true,
  });
  batch.update(rawTransactionDoc(uid, txn.id), {
    fixedMonthlyId: fixed.id,
    fixedLinkedByOwner: true, // lo anotó el dueño: sigue contando como anotado a mano
    periodMonth: currentFixed.month,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

/**
 * Auto-pago de un fijo en su día de cobro (§5.3; Etapa 2, PR 3, causa 3). Como `payFixed`, pero dentro
 * de una TRANSACCIÓN que relee el fijo del servidor y DECIDE CON ESA COPIA: la del dispositivo puede
 * estar vieja (otro dispositivo ya lo pagó, lo destinó, le cambió el día de cobro, el medio o la
 * deuda). Así dos aperturas de la app a la vez no crean dos movimientos (antes la guarda solo valía
 * dentro de una pestaña). Devuelve:
 * - 'paid' si lo pagó: con el monto, el medio y la deuda del fijo del servidor, fechado el día de
 *   cobro (D9);
 * - 'not_due' si ya no toca (pagado, auto-pagado, destinado, día de cobro aún no llega o ya no existe);
 * - el motivo para saltarlo (D9) si no se puede pagar solo, sin escribir nada. La cuenta del pago se
 *   relee también en la transacción: si ya no existe o es en divisa, se salta.
 * La cuota de un CRÉDITO (Etapa 2, PR 9, D1) lleva sus intereses y seguro, calculados con el crédito
 * releído en la transacción (su saldo de hoy en el servidor, no la copia del dispositivo): el crédito
 * baja solo el capital. Si el crédito ya no existe o está archivado, se salta.
 * Necesita conexión: sin red falla, y el watcher reintenta al volver la señal.
 */
export async function autoPayFixed(
  uid: string,
  fixedId: string,
  { todayDay, daysInMonth, context }: AutoPayFixedOptions,
): Promise<AutoPayOutcome> {
  const col = fixedMonthlyCol(uid);
  return runTransaction(col.firestore, async (tx): Promise<AutoPayOutcome> => {
    // Todas las lecturas van antes de las escrituras (regla de las transacciones de Firestore).
    const snap = await tx.get(doc(col, fixedId));
    if (!snap.exists()) return 'not_due';
    const fixed = snap.data();
    if (!isAutoPayDue(fixed, todayDay, daysInMonth)) return 'not_due';
    const skipReason = autoPaySkipReason(fixed, context);
    if (skipReason) return skipReason;
    if (fixed.paymentMethod.kind === 'account') {
      const accountSnap = await tx.get(doc(accountsCol(uid), fixed.paymentMethod.id));
      if (!accountSnap.exists()) return 'payment_method_unavailable';
      if (!isPesoAccount(accountSnap.data())) return 'payment_method_foreign';
    }
    const debtTarget = autoPayDebtTarget(fixed, context);
    let financeCost = 0;
    if (debtTarget?.kind === 'loan') {
      const loanSnap = await tx.get(doc(loansCol(uid), debtTarget.id));
      const loan = loanSnap.exists() ? loanSnap.data() : null;
      if (!loan || loan.archived) return 'debt_target_unavailable';
      financeCost = suggestedFinanceCost(loan, fixed.budgetedAmount);
    }

    // D9: el movimiento se fecha el día de cobro (no el día en que se abrió la app).
    const chargeDay = autoPayDateInput(fixed);
    const draft = buildTransactionFromFixed(fixed, {
      amount: fixed.budgetedAmount,
      date: chargeDay ? fromDateInputValue(chargeDay) : nowTimestamp(),
      paymentMethod: fixed.paymentMethod,
      debtTarget,
      financeCost,
    });
    const transactionId = addTransactionToWriter(tx, uid, draft);
    tx.update(
      rawDoc(uid, fixedId),
      paidFields(fixed.paymentMethod, fixed.budgetedAmount, transactionId, true),
    );
    return 'paid';
  });
}

/**
 * Elimina la instancia mensual de un fijo NO pagado (lo quita del checklist del mes). No toca la
 * plantilla (el molde sigue), así que el fijo puede volver a generarse el próximo mes (o este, con
 * la sincronización). Un fijo PAGADO no se elimina (D11, plan Etapa 2): borrarlo arrastraría su
 * movimiento y devolvería la plata. Su pago se deshace con `revertFixedPayment`. Un fijo no pagado
 * nunca tiene movimiento (deshacer el pago lo deja en null), así que aquí no hay saldos que mover.
 */
export async function deleteFixedMonthly(
  uid: string,
  fixed: FixedObligationMonthly,
): Promise<void> {
  if (fixed.status === 'paid') {
    throw new Error('Un fijo pagado no se elimina: primero deshaz su pago.');
  }
  await hardDelete(fixedMonthlyCol(uid), fixed.id);
}

/**
 * Vacía un mes: elimina las instancias NO pagadas de ese mes (gastos e ítems de bolsa). Los pagados
 * se conservan con su movimiento (D11). No toca la plantilla ni los presupuestos; lo quitado se puede
 * volver a agregar con la sincronización. Devuelve cuántos eliminó.
 */
export async function clearFixedMonthly(uid: string, month: string): Promise<number> {
  const { removable } = splitForCleanup(await listFixedMonthlyForMonth(uid, month));
  await Promise.all(removable.map((f) => deleteFixedMonthly(uid, f)));
  return removable.length;
}

/**
 * Deshace el pago de un fijo (Pagado → Pendiente).
 * - Si el pago lo creó la app, elimina su movimiento: eso DEVUELVE el dinero a la cuenta de origen
 *   (revierte el efecto en los saldos, §9.3).
 * - Si se enlazó con "Ya lo anoté" (`paidByLink`), el movimiento es del dueño: se DESENLAZA y se
 *   conserva (borrarlo devolvería plata que sí salió).
 * - Si se marcó "ya estaba pagado" (sin movimiento, versión anterior), no hay nada que devolver.
 */
export async function revertFixedPayment(
  uid: string,
  fixed: FixedObligationMonthly,
): Promise<void> {
  const backToPending = {
    status: 'pending',
    paidAmount: null, // al volver a pendiente se olvida el monto real previo
    transactionId: null,
    paidAt: null,
    paidByLink: false,
    updatedAt: serverTimestamp(),
  };
  if (fixed.transactionId && fixed.paidByLink) {
    const batch = writeBatch(fixedMonthlyCol(uid).firestore);
    // El movimiento se desenlaza solo si sigue existiendo y apunta a ESTE fijo: otro dispositivo pudo
    // borrarlo o enlazarlo a otro fijo (escribir a ciegas fallaría o le quitaría el enlace a ese otro).
    const txnSnap = await getDoc(doc(transactionsCol(uid), fixed.transactionId));
    if (txnSnap.exists() && txnSnap.data().fixedMonthlyId === fixed.id) {
      batch.update(rawTransactionDoc(uid, fixed.transactionId), {
        fixedMonthlyId: null,
        fixedLinkedByOwner: false,
        periodMonth: null, // vuelve al mes de su fecha, como cualquier movimiento anotado a mano
        updatedAt: serverTimestamp(),
      });
    }
    batch.update(rawDoc(uid, fixed.id), backToPending);
    await batch.commit();
    return;
  }
  if (fixed.transactionId) {
    await deleteTransaction(uid, fixed.transactionId);
  }
  await updateDoc(rawDoc(uid, fixed.id), backToPending);
}

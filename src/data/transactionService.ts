// Servicio de transacciones: el ÚNICO camino para escribir movimientos (CLAUDE.md §5.4, §9.3).
//
// Por qué aquí y no en el CRUD genérico: cada movimiento mueve saldos. La fuente de verdad son los
// movimientos; `cachedBalance`/`cachedDebt` son cachés. El documento del movimiento y el ajuste de las
// cachés se escriben en UN `writeBatch` ATÓMICO, usando `increment()` (conmutativo y seguro frente a
// carreras: no necesita leer el valor del servidor). **Offline-first (§3):** a diferencia de
// `runTransaction` —que EXIGE conexión para leer el valor del servidor—, `writeBatch` se ENCOLA sin red
// y sincroniza al reconectar, así registrar un gasto funciona offline. La lectura del movimiento viejo
// (editar/borrar) usa `getDoc`, que offline cae a la caché local. La red de seguridad ante cualquier
// desfase de cachés sigue siendo `recalculateBalances` ("Recalcular saldos").
import { FirebaseError } from 'firebase/app';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  increment,
  runTransaction,
  serverTimestamp,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  accountsCol,
  cardsCol,
  fixedMonthlyCol,
  loansCol,
  transactionsCol,
  CURRENT_SCHEMA_VERSION,
} from './collections';
import { assertValidTransaction } from '../domain/validation';
import {
  editTransactionDelta,
  recomputeBalances,
  revertTransaction,
  transactionDelta,
  type BalanceSeeds,
  type LedgerDelta,
} from '../domain/ledger';
import { listAll } from './crud';
import { applyBudgetBoosts } from './budgetBoostService';
import { foreignDelta } from '../domain/foreignLedger';
import { foreignCardDelta } from '../domain/foreignCardLedger';
import { stillPaysFixed } from '../domain/fixed';
import type { FixedObligationMonthly, TransactionDraft } from '../domain/types';
import type { LedgerWriter } from './LedgerWriter';
import type { RecalculationCorrections } from './RecalculationCorrections';
import type { QueuedTransaction } from './QueuedTransaction';
import type { QueuedEdit } from './QueuedEdit';

export type { RecalculationCorrections } from './RecalculationCorrections';
export type { QueuedTransaction } from './QueuedTransaction';
export type { QueuedWrite } from './QueuedWrite';
export type { QueuedEdit } from './QueuedEdit';

function requireDb() {
  if (!db) throw new Error('Firestore no está configurado. Define las claves en .env.local.');
  return db;
}

/** Ref "cruda" (sin converter) para escribir/actualizar campos sueltos con FieldValue. */
function rawDoc(col: { path: string }, id: string): DocumentReference {
  return doc(requireDb(), col.path, id);
}

/** Nueva ref con id autogenerado (cruda), para escribir un documento nuevo sin converter. */
function newRawDoc(col: { path: string }): DocumentReference {
  return doc(collection(requireDb(), col.path));
}

/**
 * Aplica un delta de saldos a las cachés de las entidades afectadas, dentro de un `writeBatch`. Cada
 * mapa del delta dice cuánto cambia esa caché (con `increment()`, conmutativo):
 *   cuentas → cachedBalance | tarjetas → cachedDebt | créditos → cachedBalance
 */
function applyDeltaToBatch(batch: LedgerWriter, uid: string, delta: LedgerDelta): void {
  const stamp = serverTimestamp();
  for (const [id, amount] of Object.entries(delta.accounts)) {
    if (amount === 0) continue;
    batch.update(rawDoc(accountsCol(uid), id), {
      cachedBalance: increment(amount),
      updatedAt: stamp,
    });
  }
  for (const [id, amount] of Object.entries(delta.cards)) {
    if (amount === 0) continue;
    batch.update(rawDoc(cardsCol(uid), id), { cachedDebt: increment(amount), updatedAt: stamp });
  }
  for (const [id, amount] of Object.entries(delta.loans)) {
    if (amount === 0) continue;
    batch.update(rawDoc(loansCol(uid), id), { cachedBalance: increment(amount), updatedAt: stamp });
  }
}

/**
 * Aplica al batch el efecto de un movimiento sobre el MONTO EN DIVISA de las cuentas (decisión
 * 2026-07-09): cualquier movimiento en divisa (ingreso, gasto, transferencia misma-moneda,
 * ajuste de reconciliación) mueve `Account.foreignAmount` — la fuente de verdad de las cuentas
 * en moneda extranjera; el COP mostrado es su conversión en vivo. Va en el MISMO batch que los
 * saldos COP (todo o nada). `factor` permite netear revertir el movimiento viejo (−1) y aplicar
 * el nuevo (+1) en una sola escritura por cuenta.
 */
function applyForeignDeltaToBatch(
  batch: LedgerWriter,
  uid: string,
  entries: Array<{
    txn: Pick<
      TransactionDraft,
      | 'type'
      | 'source'
      | 'destination'
      | 'foreignAmount'
      | 'adjustmentDirection'
      | 'destinationAmount'
      | 'destinationForeignAmount'
    >;
    factor: 1 | -1;
  }>,
): void {
  const perAccount: Record<string, number> = {};
  for (const { txn, factor } of entries) {
    for (const delta of foreignDelta(txn)) {
      perAccount[delta.accountId] = (perAccount[delta.accountId] ?? 0) + delta.amount * factor;
    }
  }
  for (const [id, amount] of Object.entries(perAccount)) {
    if (amount === 0) continue;
    batch.update(rawDoc(accountsCol(uid), id), {
      foreignAmount: increment(amount),
      updatedAt: serverTimestamp(),
    });
  }
}

// Aplica al batch el delta en DIVISA sobre los pools de deuda de una tarjeta multimoneda
// (`foreignDebts[moneda]`), espejo de applyForeignDeltaToBatch pero sobre `cardsCol`. `factor` netea
// viejo/nuevo al editar. Un gasto/ajuste en divisa con tarjeta mueve solo el pool de SU moneda (no la
// deuda COP, §ledger). Se escribe con notación de punto (`foreignDebts.USD`), que crea el mapa/clave
// si no existe; `increment` es conmutativo y se encola offline.
function applyForeignCardDeltaToBatch(
  batch: LedgerWriter,
  uid: string,
  entries: Array<{
    txn: Pick<
      TransactionDraft,
      'type' | 'source' | 'foreignCurrency' | 'foreignAmount' | 'adjustmentDirection'
    >;
    factor: 1 | -1;
  }>,
): void {
  // perCard[cardId][currency] = monto acumulado en esa divisa.
  const perCard: Record<string, Record<string, number>> = {};
  for (const { txn, factor } of entries) {
    for (const delta of foreignCardDelta(txn)) {
      const byCurrency = (perCard[delta.cardId] ??= {});
      byCurrency[delta.currency] = (byCurrency[delta.currency] ?? 0) + delta.amount * factor;
    }
  }
  for (const [id, byCurrency] of Object.entries(perCard)) {
    const patch: Record<string, unknown> = {};
    for (const [currency, amount] of Object.entries(byCurrency)) {
      if (amount === 0) continue;
      patch[`foreignDebts.${currency}`] = increment(amount);
    }
    if (Object.keys(patch).length === 0) continue;
    patch.updatedAt = serverTimestamp();
    batch.update(rawDoc(cardsCol(uid), id), patch);
  }
}

/**
 * Agrega a un lote o transacción EXISTENTE (`LedgerWriter`) el documento del movimiento y su efecto en
 * los saldos, SIN commitear: el caller decide qué más entra en el mismo commit atómico (p.ej. pagar un
 * fijo escribe el movimiento y la marca de pagado juntos, §5.3). Devuelve el id que tendrá el
 * movimiento. No hace lecturas: en un lote, el commit del caller se ENCOLA offline; en una
 * transacción (auto-pago, Etapa 2, PR 3), las lecturas las hace el caller antes de llamar aquí.
 */
export function addTransactionToWriter(
  batch: LedgerWriter,
  uid: string,
  draft: TransactionDraft,
): string {
  assertValidTransaction(draft); // una transacción inválida no se guarda (§11)
  const newRef = newRawDoc(transactionsCol(uid)); // id generado antes del commit
  batch.set(newRef, {
    ...draft,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  applyDeltaToBatch(batch, uid, transactionDelta(draft));
  applyForeignDeltaToBatch(batch, uid, [{ txn: draft, factor: 1 }]);
  applyForeignCardDeltaToBatch(batch, uid, [{ txn: draft, factor: 1 }]);
  return newRef.id;
}

/**
 * Crea un movimiento y aplica su efecto en los saldos, en un batch atómico, SIN esperar al servidor
 * (CLAUDE.md §16.1: guardar no debe bloquear la captura). Al volver, el movimiento ya está en la
 * caché local y las pantallas lo muestran; `synced` resuelve cuando el servidor lo confirma.
 *
 * Por qué no basta `await batch.commit()`: esa promesa resuelve con la confirmación del SERVIDOR.
 * Sin red queda pendiente hasta reconectar (aunque la escritura ya esté encolada), y con red lenta
 * hace esperar al usuario sin necesidad.
 */
export function queueTransaction(uid: string, draft: TransactionDraft): QueuedTransaction {
  const batch = writeBatch(requireDb());
  const id = addTransactionToWriter(batch, uid, draft);
  // Aumentos de presupuesto ligados al ingreso (§5.9): suben el tope del mes elegido. Paso aparte
  // del batch (no afectan saldos), tras la confirmación del movimiento.
  const synced = batch.commit().then(() => applyBudgetBoosts(uid, draft.budgetBoosts, 1));
  return { id, synced };
}

/** Crea un movimiento y ESPERA a que el servidor lo confirme (sin red: hasta reconectar). */
export async function createTransaction(uid: string, draft: TransactionDraft): Promise<string> {
  const { id, synced } = queueTransaction(uid, draft);
  await synced;
  return id;
}

/**
 * El fijo mensual que este movimiento paga (lo generó al pagarse, o se enlazó con "Ya lo anoté"), SOLO
 * si aún apunta a ESTE movimiento (no si se deshizo y se volvió a pagar con otro). `null` si el
 * movimiento no viene de un fijo.
 */
async function linkedFixed(
  uid: string,
  txnId: string,
  fixedMonthlyId: string | null | undefined,
): Promise<FixedObligationMonthly | null> {
  if (!fixedMonthlyId) return null;
  const fixedSnap = await getDoc(doc(fixedMonthlyCol(uid), fixedMonthlyId));
  if (!fixedSnap.exists() || fixedSnap.data().transactionId !== txnId) return null;
  return fixedSnap.data();
}

/** Campos que devuelven un fijo a "Pendiente" cuando su movimiento deja de pagarlo. */
function fixedBackToPending(): Record<string, unknown> {
  return {
    status: 'pending',
    transactionId: null,
    paidAmount: null,
    paidAt: null,
    paidByLink: false, // ya no hay movimiento enlazado ("Ya lo anoté", D2)
    updatedAt: serverTimestamp(),
  };
}

/**
 * Edita un movimiento: revierte su efecto anterior y aplica el nuevo (§9.3), recalculando los saldos
 * afectados. Lee el movimiento viejo con `getDoc` (offline cae a la caché local) y escribe en batch
 * SIN esperar al servidor (ver `queueTransaction`); `synced` resuelve con su confirmación.
 * `touchesBudgets` avisa si hay aumentos de presupuesto que se ajustan tras confirmar.
 * Si el movimiento es el pago de un fijo, el fijo se pone al día en el MISMO batch:
 * - sigue siendo su pago (`stillPaysFixed`): toma el monto real (§5.3) y el medio del movimiento, para
 *   que Fijos no siga mostrando los viejos;
 * - dejó de serlo (p.ej. se pasó a transferencia): el fijo vuelve a pendiente y el movimiento suelta el
 *   enlace, como si se hubiera deshecho el pago sin borrar el movimiento.
 */
export async function queueTransactionEdit(
  uid: string,
  id: string,
  newDraft: TransactionDraft,
): Promise<QueuedEdit> {
  assertValidTransaction(newDraft);
  const ref = doc(transactionsCol(uid), id);

  const snap = await getDoc(ref); // online: servidor; offline: caché local
  if (!snap.exists()) throw new Error('La transacción a editar no existe.');
  const oldTxn = snap.data();
  const oldBoosts = oldTxn.budgetBoosts;
  const fixed = await linkedFixed(uid, id, oldTxn.fixedMonthlyId);
  const paysFixed = fixed !== null && stillPaysFixed(fixed, newDraft);

  const delta = editTransactionDelta(oldTxn, newDraft);
  const batch = writeBatch(requireDb());
  batch.update(rawDoc(transactionsCol(uid), id), {
    ...newDraft,
    // Siempre refleja los boosts del nuevo draft (vacío si el tipo dejó de ser ingreso): así no
    // queda un `budgetBoosts` viejo que se revertiría doble al borrar luego el movimiento.
    budgetBoosts: newDraft.budgetBoosts ?? [],
    // Igual con la divisa: si el ingreso dejó de ser en divisa (o de ser ingreso), se limpia para
    // que borrar el movimiento después no revierta un monto que ya no aplica.
    foreignCurrency: newDraft.foreignCurrency ?? null,
    foreignAmount: newDraft.foreignAmount ?? null,
    // Igual con la pata de destino de una transferencia cross-moneda: si el nuevo draft ya no la
    // lleva, se limpia para que un borrado posterior no revierta un monto que ya no aplica.
    destinationAmount: newDraft.destinationAmount ?? null,
    destinationForeignCurrency: newDraft.destinationForeignCurrency ?? null,
    destinationForeignAmount: newDraft.destinationForeignAmount ?? null,
    // El enlace al fijo lo decide este servicio, no el formulario: se conserva mientras el movimiento
    // siga pagando el fijo y se suelta (con su mes contable) cuando deja de hacerlo.
    ...(fixed && paysFixed ? { fixedMonthlyId: fixed.id } : {}),
    ...(fixed && !paysFixed
      ? { fixedMonthlyId: null, fixedLinkedByOwner: false, periodMonth: null }
      : {}),
    updatedAt: serverTimestamp(),
  });
  applyDeltaToBatch(batch, uid, delta);
  // Divisa: revierte el efecto del movimiento viejo y aplica el del nuevo (neteado por cuenta).
  applyForeignDeltaToBatch(batch, uid, [
    { txn: oldTxn, factor: -1 },
    { txn: newDraft, factor: 1 },
  ]);
  applyForeignCardDeltaToBatch(batch, uid, [
    { txn: oldTxn, factor: -1 },
    { txn: newDraft, factor: 1 },
  ]);
  if (fixed) {
    batch.update(
      rawDoc(fixedMonthlyCol(uid), fixed.id),
      paysFixed
        ? {
            paidAmount: newDraft.amount,
            paymentMethod: newDraft.source ?? fixed.paymentMethod,
            updatedAt: serverTimestamp(),
          }
        : fixedBackToPending(),
    );
  }
  // Aumentos de presupuesto ligados (§5.9): revierte los viejos y aplica los nuevos.
  const synced = batch.commit().then(async () => {
    await applyBudgetBoosts(uid, oldBoosts, -1);
    await applyBudgetBoosts(uid, newDraft.budgetBoosts, 1);
  });
  const touchesBudgets = (oldBoosts?.length ?? 0) > 0 || (newDraft.budgetBoosts?.length ?? 0) > 0;
  return { synced, touchesBudgets };
}

/** Edita un movimiento y ESPERA a que el servidor lo confirme (sin red: hasta reconectar). */
export async function editTransaction(
  uid: string,
  id: string,
  newDraft: TransactionDraft,
): Promise<void> {
  const { synced } = await queueTransactionEdit(uid, id, newDraft);
  await synced;
}

/**
 * Elimina un movimiento y revierte su efecto en los saldos, en un batch atómico, SIN esperar al
 * servidor (ver `queueTransaction`). Si el movimiento lo generó un fijo al pagarse
 * (`fixedMonthlyId`), ese fijo vuelve a "Pendiente" en el MISMO batch: así borrar el movimiento desde
 * el Registro deja el fijo consistente. Solo se revierte si el fijo aún apunta a ESTE movimiento (no
 * si ya se volvió a pagar con otro). Lecturas con `getDoc` (offline → caché, que ya incluye las
 * escrituras locales pendientes: sirve para "Deshacer" un movimiento recién creado).
 */
export async function queueTransactionDelete(uid: string, id: string): Promise<QueuedEdit> {
  const snap = await getDoc(doc(transactionsCol(uid), id));
  // Ya no existe: nada que revertir.
  if (!snap.exists()) return { synced: Promise.resolve(), touchesBudgets: false };
  const data = snap.data();

  // Si el movimiento lo creó un fijo, ese fijo vuelve a pendiente — solo si aún apunta a ESTE.
  const fixed = await linkedFixed(uid, id, data.fixedMonthlyId);

  const delta = revertTransaction(data);
  const batch = writeBatch(requireDb());
  const txnRef = rawDoc(transactionsCol(uid), id);
  // Precondición (Etapa 2, PR 4, causa 8): el movimiento debe seguir existiendo EN EL SERVIDOR. Un
  // `update` exige que el documento exista, así que si otro borrado ya lo quitó (Deshacer + Registro,
  // doble toque) o el servidor nunca aplicó su alta, el lote entero se rechaza y su efecto no se
  // revierte dos veces (ni se devuelve plata que nunca salió). La lectura de arriba no basta: viene de
  // la caché y los dos borrados la ven igual.
  batch.update(txnRef, { updatedAt: serverTimestamp() });
  batch.delete(txnRef);
  applyDeltaToBatch(batch, uid, delta);
  // Divisa: al borrar un ingreso en divisa, su monto original sale de la fuente de verdad.
  applyForeignDeltaToBatch(batch, uid, [{ txn: data, factor: -1 }]);
  applyForeignCardDeltaToBatch(batch, uid, [{ txn: data, factor: -1 }]);
  if (fixed) batch.update(rawDoc(fixedMonthlyCol(uid), fixed.id), fixedBackToPending());
  // Revierte los aumentos de presupuesto que este ingreso había aplicado (§5.9).
  const synced = batch.commit().then(
    () => applyBudgetBoosts(uid, data.budgetBoosts, -1),
    (error: unknown) => alreadyDeletedOrThrow(error, txnRef),
  );
  // Esa reversión ocurre cuando el servidor confirma: quien elimina debería esperar `synced`.
  return { synced, touchesBudgets: (data.budgetBoosts?.length ?? 0) > 0 };
}

/**
 * Un borrado rechazado con 'not-found' porque el movimiento ya no estaba en el servidor (otro borrado
 * ganó, o su alta nunca se aplicó) no es un error: el movimiento ya no existe y no había nada que
 * revertir. Si el movimiento SIGUE en el servidor, lo que faltaba era otra cosa (p.ej. su cuenta) y el
 * borrado de verdad falló: se relanza el error.
 */
async function alreadyDeletedOrThrow(error: unknown, txnRef: DocumentReference): Promise<void> {
  if (!(error instanceof FirebaseError && error.code === 'not-found')) throw error;
  const stillThere = await getDocFromServer(txnRef).then(
    (snap) => snap.exists(),
    () => true, // si no se puede comprobar, se avisa el error
  );
  if (stillThere) throw error;
}

/** Elimina un movimiento y ESPERA a que el servidor lo confirme (sin red: hasta reconectar). */
export async function deleteTransaction(uid: string, id: string): Promise<void> {
  const { synced } = await queueTransactionDelete(uid, id);
  await synced;
}

/**
 * Recálculo total de TODOS los saldos (CLAUDE.md §9.3): reconstruye `cachedBalance` de cuentas
 * y créditos y `cachedDebt` de tarjetas desde su semilla de onboarding más todos los movimientos,
 * y corrige las cachés que hayan divergido. Devuelve las correcciones aplicadas por entidad (por
 * si se quiere auditar/loguear). Es la válvula de seguridad cuando una caché incremental se desfasa.
 *
 * Semillas: las cuentas guardan `initialBalance`; tarjetas y créditos guardan `initialDebt` /
 * `seedBalance`. Los docs creados ANTES de persistir esas semillas (tarjetas/créditos viejos) no
 * la tienen: se RECUPERA asumiendo que la caché actual es correcta (semilla = caché − Σ deltas) y
 * se PERSISTE de paso (backfill), para que a partir de aquí el recálculo detecte divergencias.
 */
export async function recalculateBalances(uid: string): Promise<RecalculationCorrections> {
  const [accounts, cards, loans, transactions] = await Promise.all([
    listAll(accountsCol(uid)),
    listAll(cardsCol(uid)),
    listAll(loansCol(uid)),
    listAll(transactionsCol(uid)),
  ]);

  // Suma pura de los deltas (semillas en 0): sirve para recuperar la semilla de los docs viejos.
  const deltaOnly = recomputeBalances({ accounts: {}, cards: {}, loans: {} }, transactions);

  // Semilla a usar: la persistida si existe; si no (doc viejo), la derivada de la caché actual.
  const seedFor = (cache: number, persisted: number | undefined, deltaSum: number): number =>
    persisted ?? cache - deltaSum;

  const seeds: BalanceSeeds = {
    accounts: Object.fromEntries(accounts.map((a) => [a.id, a.initialBalance])),
    cards: Object.fromEntries(
      cards.map((c) => [c.id, seedFor(c.cachedDebt, c.initialDebt, deltaOnly.cards[c.id] ?? 0)]),
    ),
    loans: Object.fromEntries(
      loans.map((l) => [l.id, seedFor(l.cachedBalance, l.seedBalance, deltaOnly.loans[l.id] ?? 0)]),
    ),
  };

  const recomputed = recomputeBalances(seeds, transactions);

  const corrections: RecalculationCorrections = { accounts: {}, cards: {}, loans: {} };
  await runTransaction(requireDb(), async (tx) => {
    for (const account of accounts) {
      const correct = recomputed.accounts[account.id] ?? account.initialBalance;
      if (correct !== account.cachedBalance) {
        corrections.accounts[account.id] = correct - account.cachedBalance;
        tx.update(rawDoc(accountsCol(uid), account.id), {
          cachedBalance: correct,
          updatedAt: serverTimestamp(),
        });
      }
    }
    for (const card of cards) {
      const seed = seeds.cards[card.id] ?? card.cachedDebt;
      const correct = recomputed.cards[card.id] ?? seed;
      const patch: Record<string, unknown> = {};
      if (correct !== card.cachedDebt) {
        corrections.cards[card.id] = correct - card.cachedDebt;
        patch.cachedDebt = correct;
      }
      if (card.initialDebt === undefined) patch.initialDebt = seed; // backfill semilla del doc viejo
      if (Object.keys(patch).length > 0) {
        patch.updatedAt = serverTimestamp();
        tx.update(rawDoc(cardsCol(uid), card.id), patch);
      }
    }
    for (const loan of loans) {
      const seed = seeds.loans[loan.id] ?? loan.cachedBalance;
      const correct = recomputed.loans[loan.id] ?? seed;
      const patch: Record<string, unknown> = {};
      if (correct !== loan.cachedBalance) {
        corrections.loans[loan.id] = correct - loan.cachedBalance;
        patch.cachedBalance = correct;
      }
      if (loan.seedBalance === undefined) patch.seedBalance = seed; // backfill semilla del doc viejo
      if (Object.keys(patch).length > 0) {
        patch.updatedAt = serverTimestamp();
        tx.update(rawDoc(loansCol(uid), loan.id), patch);
      }
    }
  });

  return corrections;
}

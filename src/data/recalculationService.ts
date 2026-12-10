// "Recalcular saldos" (CLAUDE.md §9.3; Etapa 2, PR 6): la válvula de seguridad cuando una caché de
// saldo se desfasa de sus movimientos. Va en dos pasos, para que nada se escriba sin que el dueño lo vea:
//
//   1. `previewRecalculation`: espera a que el servidor confirme lo pendiente de este dispositivo, lee
//      TODO del servidor (no de la caché local) y arma la vista previa con el plan puro del dominio
//      (`planRecalculation`) más el diagnóstico de pagos de fijos (`auditFixedPayments`). No escribe.
//   2. `applyRecalculation`: dentro de una transacción relee cada entidad que va a cambiar. Si alguna ya
//      no vale lo que se vio en la vista previa (un movimiento nuevo, otro dispositivo), no escribe nada y
//      responde 'stale' para que se repita la vista previa. Si todo sigue igual, guarda un respaldo de los
//      valores anteriores en el documento del usuario y escribe los valores correctos, en el mismo commit.
//      Solo relee las entidades que va a escribir: las que ya cuadraban no se tocan.
//
// Por qué releer las entidades y no los movimientos: una transacción del SDK web solo lee documentos
// sueltos, no consultas. Pero cada movimiento mueve las cachés de sus entidades en el MISMO commit, así
// que si las cachés no cambiaron desde la vista previa, la suma de sus movimientos tampoco (un movimiento
// que se agregó y se borró entre medias deja las dos iguales, y lo calculado sigue valiendo).
//
// Necesita conexión: sin señal avisa de una vez y no se escribe nada.
import {
  doc,
  getDocsFromServer,
  runTransaction,
  serverTimestamp,
  waitForPendingWrites,
  type CollectionReference,
  type DocumentReference,
  type Firestore,
  type Transaction as FirestoreTransaction,
} from 'firebase/firestore';
import { db } from './firebase';
import { accountsCol, cardsCol, fixedMonthlyCol, loansCol, transactionsCol } from './collections';
import {
  accountLedgerState,
  cardLedgerState,
  loanLedgerState,
  planRecalculation,
  sameLedgerState,
  type LedgerPatch,
  type LedgerState,
  type RecalculationPlan,
} from '../domain/recalculation';
import { auditFixedPayments } from '../domain/ledgerAudit';
import type { EntityRef } from '../domain/types';
import type { RecalculationPreview } from './RecalculationPreview';

export type { RecalculationPreview } from './RecalculationPreview';

/** Cuánto esperar a que el servidor confirme lo pendiente antes de rendirse (sin señal no llega). */
const PENDING_WRITES_TIMEOUT_MS = 20_000;

const OFFLINE_MESSAGE =
  'Recalcular necesita conexión para leer lo último del servidor. Revisa tu red e inténtalo de nuevo.';
// El tope se agota también CON red: si el almacenamiento local del dispositivo se cuelga (iPhone), lo
// pendiente nunca se confirma. Por eso este aviso no le echa la culpa solo a la conexión.
const SYNC_TIMEOUT_MESSAGE =
  'Recalcular no pudo confirmar lo último que anotaste con el servidor. Si tu red está bien, cierra la app del todo, vuelve a abrirla e inténtalo de nuevo.';

/** Cómo terminó una corrección: se escribió, o los saldos cambiaron desde la vista previa y no. */
export type RecalculationOutcome = 'applied' | 'stale';

/** Lo que se vio en la vista previa ya no vale: aborta la transacción sin escribir nada. */
class StaleRecalculationError extends Error {}

function requireDb(): Firestore {
  if (!db) throw new Error('Firestore no está configurado. Define las claves en .env.local.');
  return db;
}

/**
 * Espera a que el servidor confirme las escrituras pendientes de este dispositivo: si no, la lectura
 * vería un saldo que todavía no incluye lo último anotado. Sin señal (o con el almacenamiento local
 * colgado) nunca llega, así que tiene tope.
 */
async function waitForServerSync(firestore: Firestore): Promise<void> {
  // Sin red ni lo pendiente se confirma ni el servidor responde: avisar de una vez, sin esperar el tope.
  if (typeof navigator !== 'undefined' && navigator.onLine === false)
    throw new Error(OFFLINE_MESSAGE);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(SYNC_TIMEOUT_MESSAGE)), PENDING_WRITES_TIMEOUT_MS);
  });
  try {
    await Promise.race([waitForPendingWrites(firestore), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Lee una colección completa del SERVIDOR (no de la caché local, que puede estar vieja). */
async function readFromServer<T>(col: CollectionReference<T>): Promise<T[]> {
  const snap = await getDocsFromServer(col);
  return snap.docs.map((d) => d.data());
}

/**
 * Paso 1: lo que cambiaría y el diagnóstico de los fijos. No escribe nada.
 *
 * El ORDEN de las lecturas importa: cada consulta lee el servidor en su propio momento (no son una foto
 * única). Primero las entidades y DESPUÉS los movimientos: así, si un movimiento llega entre las dos
 * lecturas (otro dispositivo, el auto-pago), la caché leída es la de antes de él y al confirmar ya no
 * coincide con la del servidor → 'stale', sin escribir. Al revés, la caché ya lo incluiría, el cálculo no,
 * y la relectura dejaría pasar una corrección equivocada (o guardaría una semilla equivocada).
 * El diagnóstico de fijos sí puede mostrar un falso aviso en esa carrera; solo lista, no escribe.
 */
export async function previewRecalculation(uid: string): Promise<RecalculationPreview> {
  await waitForServerSync(requireDb());
  const [accounts, cards, loans] = await Promise.all([
    readFromServer(accountsCol(uid)),
    readFromServer(cardsCol(uid)),
    readFromServer(loansCol(uid)),
  ]);
  const [transactions, fixeds] = await Promise.all([
    readFromServer(transactionsCol(uid)),
    readFromServer(fixedMonthlyCol(uid)),
  ]);
  return {
    plan: planRecalculation({ accounts, cards, loans, transactions }),
    audit: auditFixedPayments(transactions, fixeds),
  };
}

/** Relee dentro de la transacción el estado de saldos de una entidad; null si ya no existe. */
async function readLedgerState(
  tx: FirestoreTransaction,
  uid: string,
  entity: EntityRef,
): Promise<LedgerState | null> {
  switch (entity.kind) {
    case 'account': {
      const snap = await tx.get(doc(accountsCol(uid), entity.id));
      return snap.exists() ? accountLedgerState(snap.data()) : null;
    }
    case 'card': {
      const snap = await tx.get(doc(cardsCol(uid), entity.id));
      return snap.exists() ? cardLedgerState(snap.data()) : null;
    }
    case 'loan': {
      const snap = await tx.get(doc(loansCol(uid), entity.id));
      return snap.exists() ? loanLedgerState(snap.data()) : null;
    }
  }
}

/** Ref "cruda" (sin converter) para escribir campos sueltos con `serverTimestamp()`. */
function rawLedgerDoc(firestore: Firestore, uid: string, entity: EntityRef): DocumentReference {
  const col = { account: accountsCol, card: cardsCol, loan: loansCol }[entity.kind](uid);
  return doc(firestore, col.path, entity.id);
}

/** Respaldo de los valores anteriores: el último recálculo que corrigió saldos, en el documento del usuario. */
function buildBackup(patches: LedgerPatch[]) {
  return {
    at: serverTimestamp(),
    entries: patches.map((p) => ({ kind: p.entity.kind, id: p.entity.id, before: p.before })),
  };
}

/**
 * Paso 2: escribe lo que mostró la vista previa, solo si los saldos no cambiaron desde entonces. Si
 * cambiaron, no escribe nada y responde 'stale'.
 */
export async function applyRecalculation(
  uid: string,
  plan: RecalculationPlan,
): Promise<RecalculationOutcome> {
  if (plan.patches.length === 0) return 'applied';
  const firestore = requireDb();
  await waitForServerSync(firestore);
  try {
    await runTransaction(firestore, async (tx) => {
      // En una transacción todas las lecturas van antes que las escrituras.
      const fresh = await Promise.all(plan.patches.map((p) => readLedgerState(tx, uid, p.entity)));
      plan.patches.forEach((patch, i) => {
        const state = fresh[i];
        if (!state || !sameLedgerState(state, patch.before)) throw new StaleRecalculationError();
      });

      // El respaldo va en un campo del documento del usuario (como la limpieza de 0.7.0): las reglas
      // no permiten colecciones nuevas. Guarda solo el último recálculo que corrigió algún saldo:
      // guardar solo semillas no cambia ningún saldo, así que no pisa el respaldo anterior.
      if (plan.changes.length > 0) {
        tx.set(
          doc(firestore, 'users', uid),
          { recalculationBackup: buildBackup(plan.patches) },
          { merge: true },
        );
      }
      for (const patch of plan.patches) {
        tx.update(rawLedgerDoc(firestore, uid, patch.entity), {
          ...patch.fields,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    if (err instanceof StaleRecalculationError) return 'stale';
    throw err;
  }
  return 'applied';
}

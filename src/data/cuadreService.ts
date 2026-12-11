// Cuadrar contra el banco (CLAUDE.md §5.7; Etapa 2, PR 11). Capa de datos de la hoja de Cuadrar.
//
// POR QUÉ así:
//   - No espera al servidor (§16.1, como Anotar): el movimiento del motivo y la fecha del cuadre van en
//     UN lote atómico que se encola sin red; `synced` avisa cuando el servidor lo confirma.
//   - Relee la entidad al confirmar (de la caché si no hay red, que ya trae lo pendiente): si su valor ya
//     no es el que la hoja mostró, no cuadra (CuadreStaleError). Así nunca se crea un movimiento por una
//     diferencia distinta a la que el dueño vio.
//   - La diferencia es contra la caché (D15). Si la caché no coincide con los movimientos, la hoja ofrece
//     Recalcular antes; eso lo decide la pantalla con `cuadreNeedsRecalculation`.
import { doc, getDoc, Timestamp, writeBatch, type DocumentReference } from 'firebase/firestore';
import { db } from './firebase';
import { accountsCol, cardsCol, loansCol } from './collections';
import { addTransactionToWriter, queueTransactionDelete } from './transactionService';
import {
  buildCuadreMovement,
  cuadreCurrencyError,
  cuadreDirection,
  cuadreRegisteredValue,
  type CuadreSubject,
} from '../domain/cuadrar';
import { roundForeign } from '../domain/foreignLedger';
import type { EntityRef } from '../domain/types';
import type { CuadreRequest } from './CuadreRequest';
import type { QueuedCuadre } from './QueuedCuadre';
import type { QueuedWrite } from './QueuedWrite';

export type { CuadreRequest } from './CuadreRequest';
export type { QueuedCuadre } from './QueuedCuadre';

/** El valor de la entidad cambió entre que la hoja lo mostró y el dueño confirmó. */
export class CuadreStaleError extends Error {
  readonly current: number;
  constructor(current: number) {
    super('El saldo cambió mientras cuadrabas. Revisa la diferencia y confirma otra vez.');
    this.name = 'CuadreStaleError';
    this.current = current;
  }
}

function requireDb() {
  if (!db) throw new Error('Firebase no está configurado.');
  return db;
}

/** Lee la entidad (caché si no hay red) y la devuelve con su tipo. null si ya no existe. */
async function readSubject(uid: string, entity: EntityRef): Promise<CuadreSubject | null> {
  if (entity.kind === 'account') {
    const snap = await getDoc(doc(accountsCol(uid), entity.id));
    return snap.exists() ? { kind: 'account', entity: snap.data() } : null;
  }
  if (entity.kind === 'card') {
    const snap = await getDoc(doc(cardsCol(uid), entity.id));
    return snap.exists() ? { kind: 'card', entity: snap.data() } : null;
  }
  const snap = await getDoc(doc(loansCol(uid), entity.id));
  return snap.exists() ? { kind: 'loan', entity: snap.data() } : null;
}

/** El documento de la entidad sin converter: el lote solo escribe la fecha del cuadre. */
function rawEntityDoc(uid: string, entity: EntityRef): DocumentReference {
  const col =
    entity.kind === 'account'
      ? accountsCol(uid)
      : entity.kind === 'card'
        ? cardsCol(uid)
        : loansCol(uid);
  return doc(requireDb(), col.path, entity.id);
}

function categoryFor(request: CuadreRequest): { adjustment: string; bankCosts: string } {
  const { adjustment, bankCosts } = request.categories;
  if (request.reason === 'unknown' && !adjustment)
    throw new Error('Falta la categoría de sistema "Ajuste / Reconciliación".');
  if (request.reason === 'bank_cost' && !bankCosts)
    throw new Error(
      'Falta la categoría "Costos del banco". Abre la app con conexión e intenta de nuevo.',
    );
  return { adjustment: adjustment ?? '', bankCosts: bankCosts ?? '' };
}

/**
 * Cuadra una cuenta, tarjeta o crédito: crea el movimiento del motivo (si hay diferencia) y marca la
 * fecha del cuadre, en un solo lote que NO espera al servidor. Lanza CuadreStaleError si la entidad ya no
 * dice lo que la hoja mostró, y un Error si la moneda no corresponde, falta la tasa, falta el motivo o
 * la entidad ya no existe. Nada se escribe si lanza.
 */
export async function queueCuadre(uid: string, request: CuadreRequest): Promise<QueuedCuadre> {
  const subject = await readSubject(uid, request.entity);
  if (!subject) throw new Error('Esta cuenta ya no existe.');
  const currencyError = cuadreCurrencyError(subject, request.currency);
  if (currencyError) throw new Error(currencyError);

  const registered = cuadreRegisteredValue(subject, request.currency);
  if (roundForeign(registered) !== roundForeign(request.shownRegistered)) {
    throw new CuadreStaleError(registered);
  }

  const batch = writeBatch(requireDb());
  let transactionId: string | null = null;
  if (cuadreDirection(registered, request.real) !== null) {
    if (!request.reason) throw new Error('Elige a qué se debió la diferencia.');
    if (request.currency && !request.rateToCop)
      throw new Error(`Sin la tasa del día para ${request.currency} no se puede cuadrar.`);
    const draft = buildCuadreMovement({
      entity: request.entity,
      registered,
      real: request.real,
      reason: request.reason,
      date: Timestamp.now(),
      categories: categoryFor(request),
      expenseCategoryId: request.expenseCategoryId ?? null,
      note: request.note?.trim() ? request.note.trim() : null,
      foreign:
        request.currency && request.rateToCop
          ? { currency: request.currency, rateToCop: request.rateToCop }
          : null,
    });
    if (draft) transactionId = addTransactionToWriter(batch, uid, draft);
  }

  const previousCuadradaAt = subject.entity.cuadradaAt ?? null;
  // Hora del dispositivo (no la del servidor): así "Cuadrada hoy" se ve al instante, también sin red.
  batch.update(rawEntityDoc(uid, request.entity), { cuadradaAt: Timestamp.now() });
  const synced = batch.commit();
  return { entity: request.entity, transactionId, previousCuadradaAt, synced };
}

/**
 * Deshace un cuadre recién hecho: borra su movimiento (revirtiendo su efecto, como el Deshacer de
 * Anotar) y devuelve la fecha del cuadre anterior. Tampoco espera al servidor: resuelve cuando ya está
 * aplicado en el dispositivo, y `synced` avisa cuando el servidor lo confirma.
 *
 * Son dos escrituras, no una: el borrado reusa `queueTransactionDelete` (con su protección contra borrar
 * dos veces) y la fecha va aparte. Si el borrado fallara en el servidor, la fecha igual volvería a la
 * anterior; los saldos no se dañan, porque solo los mueve el borrado.
 */
export async function undoCuadre(uid: string, queued: QueuedCuadre): Promise<QueuedWrite> {
  const removal = queued.transactionId
    ? (await queueTransactionDelete(uid, queued.transactionId)).synced
    : Promise.resolve();
  const batch = writeBatch(requireDb());
  batch.update(rawEntityDoc(uid, queued.entity), { cuadradaAt: queued.previousCuadradaAt });
  const restored = batch.commit();
  return { synced: Promise.all([removal, restored]).then(() => undefined) };
}

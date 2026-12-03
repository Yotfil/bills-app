// Persistencia del registro de uso: users/{uid}/usageDays/{día}_{dispositivo}.
// Un documento por día y dispositivo evita que dos dispositivos se pisen y mantiene cada
// documento muy por debajo del límite de 1 MB de Firestore.
import {
  arrayUnion,
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { COLLECTION } from './collections';
import { db } from './firebase';
import type { UsageDay, UsageEvent } from '../domain/usage';

function usageDaysCol(uid: string) {
  if (!db) throw new Error('Firestore no está configurado. Define las claves en .env.local.');
  return collection(db, 'users', uid, COLLECTION.usageDays);
}

/**
 * Agrega eventos al documento del día. `arrayUnion` + `merge` no requiere lectura, así que la
 * escritura se encola sin conexión y sincroniza al reconectar (igual que un movimiento).
 */
export async function appendUsageEvents(
  uid: string,
  day: Omit<UsageDay, 'events'>,
  events: UsageEvent[],
): Promise<void> {
  if (events.length === 0) return;
  await setDoc(
    doc(usageDaysCol(uid), `${day.day}_${day.deviceId}`),
    {
      day: day.day,
      deviceId: day.deviceId,
      appVersion: day.appVersion,
      updatedAt: serverTimestamp(),
      events: arrayUnion(...events),
    },
    { merge: true },
  );
}

/** Lee los días registrados, opcionalmente dentro de un rango 'YYYY-MM-DD' (inclusive). */
export async function listUsageDays(
  uid: string,
  range: { from?: string; to?: string } = {},
): Promise<UsageDay[]> {
  const constraints = [];
  if (range.from) constraints.push(where('day', '>=', range.from));
  if (range.to) constraints.push(where('day', '<=', range.to));
  const snap = await getDocs(query(usageDaysCol(uid), ...constraints));
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      day: String(data.day),
      deviceId: String(data.deviceId),
      appVersion: String(data.appVersion ?? ''),
      events: (data.events ?? []) as UsageEvent[],
    };
  });
}

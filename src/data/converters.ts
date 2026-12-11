// Converters de Firestore (CLAUDE.md §9.2). Traducen dominio ↔ Firestore en UN SOLO lugar.
// Reglas del mapa de persistencia:
//   - `id` NO se guarda dentro del documento: es `doc.id`. Al leer se rehidrata en el objeto.
//   - Las fechas ya son `Timestamp` en el dominio (§9.1), así que pasan tal cual.
//   - Los campos derivados no viven en el dominio (son funciones, §derived), así que no hay
//     nada que excluir aquí; las cachés (`cachedBalance`/`cachedDebt`) SÍ se persisten.
import type {
  DocumentData,
  FirestoreDataConverter,
  QueryDocumentSnapshot,
  SnapshotOptions,
  WithFieldValue,
} from 'firebase/firestore';
import type { BaseDoc, FixedObligationMonthly } from '../domain/types';

/** Forma física en Firestore: el documento de dominio SIN su `id`. */
export type Persisted<T extends BaseDoc> = Omit<T, 'id'>;

/**
 * Converter genérico para cualquier documento con `BaseDoc`. Quita `id` al escribir y lo
 * rehidrata desde `snapshot.id` al leer. Esto mantiene la lógica de negocio sin tener que
 * saber que `id` es especial en Firestore.
 */
export function docConverter<T extends BaseDoc>(): FirestoreDataConverter<T, Persisted<T>> {
  return {
    toFirestore(model: WithFieldValue<T>): WithFieldValue<Persisted<T>> {
      // Excluimos `id`: en Firestore es la clave del documento, no un campo.
      const { id: _id, ...rest } = model as WithFieldValue<T> & { id?: unknown };
      return rest as WithFieldValue<Persisted<T>>;
    },
    fromFirestore(snapshot: QueryDocumentSnapshot<DocumentData>, options?: SnapshotOptions): T {
      const data = snapshot.data(options);
      return { id: snapshot.id, ...data } as T;
    },
  };
}

/**
 * Converter de los fijos del mes. Igual que el genérico, pero un fijo guardado en 'allocated' (destinado,
 * de una versión anterior a la Etapa 3) se lee como 'pending' (T1): sin "Destinado", lo que no está
 * pagado está pendiente, y lo que falta por pagar ya se descuenta solo del disponible. El documento no se
 * reescribe al leer: lo hace la migración (PR 7), y las reglas siguen aceptando 'allocated' hasta el PR 10
 * para no romper un dispositivo que aún tenga la versión vieja.
 */
export function fixedMonthlyConverter(): FirestoreDataConverter<
  FixedObligationMonthly,
  Persisted<FixedObligationMonthly>
> {
  const base = docConverter<FixedObligationMonthly>();
  return {
    toFirestore: base.toFirestore,
    fromFirestore(snapshot, options) {
      const fixed = base.fromFirestore(snapshot, options);
      // Se compara como texto: en el dominio el estado ya no puede ser 'allocated'.
      return (fixed.status as string) === 'allocated' ? { ...fixed, status: 'pending' } : fixed;
    },
  };
}

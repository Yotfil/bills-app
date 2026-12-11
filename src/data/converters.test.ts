import { describe, it, expect } from 'vitest';
import { Timestamp, type QueryDocumentSnapshot } from 'firebase/firestore';
import { docConverter, fixedMonthlyConverter } from './converters';
import type { Account, FixedObligationMonthly } from '../domain/types';

// El converter es la única traducción dominio ↔ Firestore (§9.2). Verificamos sus dos reglas
// clave: `id` no se guarda dentro del documento, y se rehidrata desde `doc.id` al leer.

const converter = docConverter<Account>();

describe('docConverter', () => {
  it('toFirestore quita el id (en Firestore el id es la clave del documento)', () => {
    const account = {
      id: 'acc-1',
      name: 'Ahorros',
      cachedBalance: 1_000_000,
      initialBalance: 0,
    } as unknown as Account;

    const persisted = converter.toFirestore(account) as Record<string, unknown>;
    expect(persisted).not.toHaveProperty('id');
    expect(persisted.name).toBe('Ahorros');
    expect(persisted.cachedBalance).toBe(1_000_000);
  });

  it('fromFirestore rehidrata el id desde snapshot.id', () => {
    const snapshot = {
      id: 'acc-42',
      data: () => ({ name: 'Efectivo', cachedBalance: 50_000 }),
    } as unknown as QueryDocumentSnapshot;

    const account = converter.fromFirestore(snapshot);
    expect(account.id).toBe('acc-42');
    expect(account.name).toBe('Efectivo');
    expect(account.cachedBalance).toBe(50_000);
  });

  it('ida y vuelta: leer y volver a escribir no inventa ni pierde campos (salvo id)', () => {
    const snapshot = {
      id: 'acc-7',
      data: () => ({ name: 'CDT', cachedBalance: 9, initialBalance: 9, type: 'term_deposit' }),
    } as unknown as QueryDocumentSnapshot;

    const model = converter.fromFirestore(snapshot);
    const persisted = converter.toFirestore(model) as Record<string, unknown>;
    expect(persisted).toEqual({
      name: 'CDT',
      cachedBalance: 9,
      initialBalance: 9,
      type: 'term_deposit',
    });
  });
});

// Sin "Destinado" (Etapa 3, T1): un fijo guardado en 'allocated' por una versión vieja se lee como
// pendiente. El dominio nunca ve 'allocated'; la migración reescribe los documentos (PR 7).
describe('fixedMonthlyConverter', () => {
  const converter = fixedMonthlyConverter();
  const snapshotOf = (data: Record<string, unknown>) =>
    ({ id: 'fx-1', data: () => data }) as unknown as QueryDocumentSnapshot;

  it("un fijo destinado viejo ('allocated') se lee pendiente y conserva el resto", () => {
    const allocatedAt = Timestamp.fromMillis(1_000);
    const fixed = converter.fromFirestore(
      snapshotOf({ name: 'Luz', status: 'allocated', allocatedAt, budgetedAmount: 230_000 }),
    );
    expect(fixed).toEqual({
      id: 'fx-1',
      name: 'Luz',
      status: 'pending',
      allocatedAt,
      budgetedAmount: 230_000,
    });
  });

  it('pendiente y pagado se leen tal cual', () => {
    expect(converter.fromFirestore(snapshotOf({ status: 'pending' })).status).toBe('pending');
    expect(converter.fromFirestore(snapshotOf({ status: 'paid' })).status).toBe('paid');
  });

  it('al escribir quita el id, como el converter genérico', () => {
    const persisted = converter.toFirestore({
      id: 'fx-1',
      status: 'pending',
    } as unknown as FixedObligationMonthly) as Record<string, unknown>;
    expect(persisted).toEqual({ status: 'pending' });
  });
});

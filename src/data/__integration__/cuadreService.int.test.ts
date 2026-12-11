// Tests de INTEGRACIÓN de Cuadrar (Etapa 2, PR 11) contra el Firebase Emulator Suite, que carga
// `firestore.rules`: el cuadre crea el movimiento de su motivo y marca la fecha en un solo lote que pasa
// las reglas, lleva el valor registrado al real, no cuadra si el saldo cambió desde que se mostró, y
// Deshacer lo revierte todo. Las reglas no cambian en este PR.
//
// Cómo correr: `npm run test:int` con el emulador ya arriba (`npm run emulators`). Sin emulador, se salta.
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { doc, getDocFromServer } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { FIRESTORE_EMULATOR_HOST } from '../emulatorPorts';
import { accountsCol, cardsCol, loansCol, transactionsCol } from '../collections';
import { createAccount } from '../accountRepository';
import { createCard } from '../cardRepository';
import { createLoan } from '../loanRepository';
import { CuadreStaleError, queueCuadre, undoCuadre, type CuadreRequest } from '../cuadreService';

const FIRESTORE_HOST = FIRESTORE_EMULATOR_HOST;
const PROJECT = 'demo-bills';

async function emulatorReachable(): Promise<boolean> {
  try {
    await fetch(`http://${FIRESTORE_HOST}/`);
    return true;
  } catch {
    return false;
  }
}

const ENABLED =
  import.meta.env.VITE_USE_EMULATOR === '1' && !!db && !!auth && (await emulatorReachable());

/** Aprueba un correo en la allowlist saltándose las reglas (Bearer owner = admin), como en e2e. */
async function allowEmail(email: string): Promise<void> {
  const path = `projects/${PROJECT}/databases/(default)/documents/allowlist/${encodeURIComponent(email)}`;
  await fetch(`http://${FIRESTORE_HOST}/v1/${path}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: {} }),
  });
}

const CATEGORIES = { adjustment: 'cat-ajuste', bankCosts: 'cat-banco' };

describe.skipIf(!ENABLED)('Cuadrar (integración con emulador)', () => {
  let uid: string;

  beforeAll(async () => {
    const email = `int-pr11-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.com`;
    await allowEmail(email);
    const cred = await createUserWithEmailAndPassword(auth!, email, 'test1234');
    uid = cred.user.uid;
  });

  const serverAccount = async (id: string) =>
    (await getDocFromServer(doc(accountsCol(uid), id))).data()!;
  const serverCard = async (id: string) => (await getDocFromServer(doc(cardsCol(uid), id))).data()!;
  const serverLoan = async (id: string) => (await getDocFromServer(doc(loansCol(uid), id))).data()!;
  const serverTxn = async (id: string) =>
    (await getDocFromServer(doc(transactionsCol(uid), id))).data();

  const request = (partial: Partial<CuadreRequest> & Pick<CuadreRequest, 'entity'>) =>
    ({
      currency: null,
      shownRegistered: 0,
      real: 0,
      reason: null,
      rateToCop: null,
      categories: CATEGORIES,
      ...partial,
    }) satisfies CuadreRequest;

  it('un costo del banco en una cuenta baja su saldo al real, marca la fecha y se deshace', async () => {
    const accId = await createAccount(uid, {
      name: 'Ahorros',
      type: 'savings',
      initialBalance: 800_000,
    });
    const entity = { kind: 'account' as const, id: accId };

    const queued = await queueCuadre(
      uid,
      request({ entity, shownRegistered: 800_000, real: 795_800, reason: 'bank_cost' }),
    );
    await queued.synced;
    const after = await serverAccount(accId);
    expect(after.cachedBalance).toBe(795_800);
    expect(after.cuadradaAt).toBeTruthy();
    expect(await serverTxn(queued.transactionId!)).toMatchObject({
      type: 'expense',
      amount: 4_200,
      categoryId: 'cat-banco',
      cuadre: 'bank_cost',
    });

    await (
      await undoCuadre(uid, queued)
    ).synced;
    const undone = await serverAccount(accId);
    expect(undone.cachedBalance).toBe(800_000);
    expect(undone.cuadradaAt ?? null).toBeNull();
    expect(await serverTxn(queued.transactionId!)).toBeUndefined();
  });

  it('una cuenta en dólares se cuadra en dólares y mueve su saldo en divisa y su referencia en pesos', async () => {
    const accId = await createAccount(uid, {
      name: 'Global66',
      type: 'savings',
      initialBalance: 400_000,
      foreignCurrency: 'USD',
      foreignAmount: 100,
    });
    const entity = { kind: 'account' as const, id: accId };
    const queued = await queueCuadre(
      uid,
      request({
        entity,
        currency: 'USD',
        shownRegistered: 100,
        real: 102.5,
        reason: 'income',
        rateToCop: 4_000,
      }),
    );
    await queued.synced;
    const after = await serverAccount(accId);
    expect(after.foreignAmount).toBe(102.5);
    expect(after.cachedBalance).toBe(410_000);
  });

  it('Deshacer el segundo cuadre devuelve la fecha del primero', async () => {
    const accId = await createAccount(uid, {
      name: 'Daviplata',
      type: 'savings',
      initialBalance: 10_000,
    });
    const entity = { kind: 'account' as const, id: accId };
    const first = await queueCuadre(
      uid,
      request({ entity, shownRegistered: 10_000, real: 10_000 }),
    );
    await first.synced;
    const firstAt = (await serverAccount(accId)).cuadradaAt;
    const second = await queueCuadre(
      uid,
      request({ entity, shownRegistered: 10_000, real: 9_000, reason: 'unknown' }),
    );
    await second.synced;
    await (
      await undoCuadre(uid, second)
    ).synced;
    const undone = await serverAccount(accId);
    expect(undone.cachedBalance).toBe(10_000);
    expect(undone.cuadradaAt?.toMillis()).toBe(firstAt?.toMillis());
  });

  it('sin diferencia solo marca la fecha del cuadre', async () => {
    const accId = await createAccount(uid, {
      name: 'Nequi',
      type: 'savings',
      initialBalance: 50_000,
    });
    const entity = { kind: 'account' as const, id: accId };
    const queued = await queueCuadre(
      uid,
      request({ entity, shownRegistered: 50_000, real: 50_000 }),
    );
    await queued.synced;
    expect(queued.transactionId).toBeNull();
    expect((await serverAccount(accId)).cuadradaAt).toBeTruthy();
  });

  it('si el saldo cambió desde que se mostró, no cuadra ni escribe nada', async () => {
    const accId = await createAccount(uid, {
      name: 'Efectivo',
      type: 'cash',
      initialBalance: 100_000,
    });
    const entity = { kind: 'account' as const, id: accId };
    await expect(
      queueCuadre(
        uid,
        request({ entity, shownRegistered: 90_000, real: 80_000, reason: 'unknown' }),
      ),
    ).rejects.toBeInstanceOf(CuadreStaleError);
    const untouched = await serverAccount(accId);
    expect(untouched.cachedBalance).toBe(100_000);
    expect(untouched.cuadradaAt ?? null).toBeNull();
  });

  it('los intereses que atrapa el cuadre de un crédito suben su saldo', async () => {
    const loanId = await createLoan(uid, {
      name: 'Carro',
      originalAmount: 50_000_000,
      currentBalance: 20_000_000,
      monthlyPayment: 2_700_000,
      annualRate: null,
    });
    const entity = { kind: 'loan' as const, id: loanId };
    const queued = await queueCuadre(
      uid,
      request({ entity, shownRegistered: 20_000_000, real: 20_180_000, reason: 'bank_cost' }),
    );
    await queued.synced;
    expect((await serverLoan(loanId)).cachedBalance).toBe(20_180_000);
  });

  it('"No sé" en la deuda en dólares de una tarjeta ajusta ese pool, no la deuda en pesos', async () => {
    const cardId = await createCard(uid, {
      name: 'TC',
      creditLimit: 5_000_000,
      initialDebt: 300_000,
    });
    const entity = { kind: 'card' as const, id: cardId };
    const queued = await queueCuadre(
      uid,
      request({
        entity,
        currency: 'USD',
        shownRegistered: 0,
        real: 12.5,
        reason: 'unknown',
        rateToCop: 4_000,
      }),
    );
    await queued.synced;
    const card = await serverCard(cardId);
    expect(card.cachedDebt).toBe(300_000);
    expect(card.foreignDebts?.USD).toBe(12.5);
    expect(await serverTxn(queued.transactionId!)).toMatchObject({
      type: 'adjustment',
      cuadre: 'unknown',
      foreignAmount: 12.5,
      amount: 50_000,
    });
  });
});

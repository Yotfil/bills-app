// Tests de INTEGRACIÓN de la Etapa 2, PR 7 contra el Firebase Emulator Suite, que carga
// `firestore.rules` (ver `firebase.json`):
// - D3: el abono a la deuda en dólares de una tarjeta baja su pool en dólares (no la deuda en pesos) y
//   editarlo o borrarlo lo revierte; las reglas aceptan el abono en dólares solo hacia una tarjeta.
//
// Cómo correr: `npm run test:int` con el emulador ya arriba (`npm run emulators`). Sin emulador, se salta.
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { doc, getDocFromServer, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { accountsCol, cardsCol } from '../collections';
import { createAccount } from '../accountRepository';
import { createCard } from '../cardRepository';
import { createTransaction, deleteTransaction, editTransaction } from '../transactionService';
import { nowTimestamp } from '../../lib/date';
import type { TransactionDraft } from '../../domain/types';

const FIRESTORE_HOST = '127.0.0.1:8080';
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

const draft = (partial: Partial<TransactionDraft>): TransactionDraft => ({
  date: nowTimestamp(),
  concept: 'Test',
  type: 'expense',
  amount: 1_000,
  categoryId: 'cat-test',
  source: null,
  destination: null,
  adjustmentDirection: null,
  tags: [],
  note: null,
  fixedMonthlyId: null,
  periodMonth: null,
  ...partial,
});

const DENIED = { code: 'permission-denied' };

describe.skipIf(!ENABLED)('abono a la deuda en dólares (integración con emulador)', () => {
  let uid: string;

  beforeAll(async () => {
    const email = `int-pr7-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.com`;
    await allowEmail(email);
    const cred = await createUserWithEmailAndPassword(auth!, email, 'test1234');
    uid = cred.user.uid;
  });

  // Escrituras crudas (sin el servicio ni su validación): solo las reglas deciden.
  const rawTxn = (id: string) => doc(db!, 'users', uid, 'transactions', id);
  const serverAccount = async (id: string) =>
    (await getDocFromServer(doc(accountsCol(uid), id))).data()!;
  const serverCard = async (id: string) => (await getDocFromServer(doc(cardsCol(uid), id))).data()!;

  describe('abono a la deuda en dólares de una tarjeta (D3)', () => {
    it('baja el pool en dólares y la cuenta; editarlo y borrarlo lo revierten', async () => {
      const accId = await createAccount(uid, {
        name: 'Bancolombia',
        type: 'savings',
        initialBalance: 1_000_000,
      });
      const cardId = await createCard(uid, {
        name: 'Davivienda',
        creditLimit: 5_000_000,
        initialDebt: 300_000,
      });
      const card = { kind: 'card', id: cardId } as const;
      // Una compra de 200 USD deja deuda en dólares.
      await createTransaction(
        uid,
        draft({ amount: 800_000, source: card, foreignCurrency: 'USD', foreignAmount: 200 }),
      );

      const payment = draft({
        type: 'debt_payment',
        categoryId: null,
        amount: 100_000,
        source: { kind: 'account', id: accId },
        destination: card,
        destinationForeignCurrency: 'USD',
        destinationForeignAmount: 25,
      });
      const paymentId = await createTransaction(uid, payment);
      expect((await serverAccount(accId)).cachedBalance).toBe(900_000);
      expect(await serverCard(cardId)).toMatchObject({
        cachedDebt: 300_000, // la deuda en pesos no se mueve
        foreignDebts: { USD: 175 },
      });

      // Pasarlo a la deuda en pesos: el pool en dólares vuelve y baja la deuda en pesos.
      await editTransaction(uid, paymentId, {
        ...payment,
        destinationForeignCurrency: null,
        destinationForeignAmount: null,
      });
      expect(await serverCard(cardId)).toMatchObject({
        cachedDebt: 200_000,
        foreignDebts: { USD: 200 },
      });

      // Y de vuelta a dólares; borrarlo deja todo como antes del abono.
      await editTransaction(uid, paymentId, payment);
      expect(await serverCard(cardId)).toMatchObject({
        cachedDebt: 300_000,
        foreignDebts: { USD: 175 },
      });
      await deleteTransaction(uid, paymentId);
      expect((await serverAccount(accId)).cachedBalance).toBe(1_000_000);
      expect(await serverCard(cardId)).toMatchObject({
        cachedDebt: 300_000,
        foreignDebts: { USD: 200 },
      });
    });

    const rawPayment = {
      date: nowTimestamp(),
      concept: 'Abono',
      type: 'debt_payment',
      amount: 100_000,
      categoryId: null,
      source: { kind: 'account', id: 'acc' },
      destination: { kind: 'card', id: 'tc' },
      destinationForeignCurrency: 'USD',
      destinationForeignAmount: 25,
    };

    it('las reglas aceptan el abono en dólares a una tarjeta', async () => {
      await expect(setDoc(rawTxn('raw-ok'), rawPayment)).resolves.toBeUndefined();
    });

    it('las reglas rechazan el abono en dólares a un crédito', async () => {
      await expect(
        setDoc(rawTxn('raw-loan'), { ...rawPayment, destination: { kind: 'loan', id: 'l' } }),
      ).rejects.toMatchObject(DENIED);
    });

    it('las reglas rechazan un gasto con monto en divisa de destino', async () => {
      await expect(
        setDoc(rawTxn('raw-expense'), {
          ...rawPayment,
          type: 'expense',
          categoryId: 'cat-test',
          destination: null,
        }),
      ).rejects.toMatchObject(DENIED);
    });

    it('las reglas siguen rechazando la divisa en la pata de origen de un abono', async () => {
      await expect(
        setDoc(rawTxn('raw-source'), {
          ...rawPayment,
          destinationForeignCurrency: null,
          destinationForeignAmount: null,
          foreignCurrency: 'USD',
          foreignAmount: 25,
        }),
      ).rejects.toMatchObject(DENIED);
    });
  });
});

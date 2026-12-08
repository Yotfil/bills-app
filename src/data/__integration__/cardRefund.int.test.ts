// Tests de INTEGRACIÓN de la Etapa 2, PR 8 (D4 y D14) contra el Firebase Emulator Suite, que carga
// `firestore.rules`: una devolución o un cashback se anota como un ingreso que llega a una TARJETA.
// Baja su deuda en pesos y no toca ninguna cuenta; editarlo y borrarlo lo revierten. Las reglas no
// cambian en este PR: ya aceptaban un ingreso con cualquier destino.
//
// Cómo correr: `npm run test:int` con el emulador ya arriba (`npm run emulators`). Sin emulador, se salta.
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { doc, getDocFromServer } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { FIRESTORE_EMULATOR_HOST } from '../emulatorPorts';
import { accountsCol, cardsCol } from '../collections';
import { createAccount } from '../accountRepository';
import { createCard } from '../cardRepository';
import { createTransaction, deleteTransaction, editTransaction } from '../transactionService';
import { nowTimestamp } from '../../lib/date';
import type { TransactionDraft } from '../../domain/types';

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

describe.skipIf(!ENABLED)('devolución a una tarjeta (integración con emulador)', () => {
  let uid: string;

  beforeAll(async () => {
    const email = `int-pr8-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.com`;
    await allowEmail(email);
    const cred = await createUserWithEmailAndPassword(auth!, email, 'test1234');
    uid = cred.user.uid;
  });

  const serverAccount = async (id: string) =>
    (await getDocFromServer(doc(accountsCol(uid), id))).data()!;
  const serverCard = async (id: string) => (await getDocFromServer(doc(cardsCol(uid), id))).data()!;

  it('baja la deuda de la tarjeta sin tocar cuentas; editarla y borrarla lo revierten', async () => {
    const accId = await createAccount(uid, {
      name: 'Bancolombia',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const cardId = await createCard(uid, {
      name: 'Visa',
      creditLimit: 5_000_000,
      initialDebt: 300_000,
    });
    const refund = draft({
      type: 'income',
      concept: 'Devolución',
      categoryId: null,
      amount: 35_000,
      destination: { kind: 'card', id: cardId },
    });

    const refundId = await createTransaction(uid, refund);
    expect((await serverCard(cardId)).cachedDebt).toBe(265_000);
    expect((await serverAccount(accId)).cachedBalance).toBe(1_000_000);

    // Corregir el monto mueve la deuda por la diferencia.
    await editTransaction(uid, refundId, { ...refund, amount: 50_000 });
    expect((await serverCard(cardId)).cachedDebt).toBe(250_000);

    // Si en realidad entró a la cuenta, la deuda vuelve y sube el saldo.
    await editTransaction(uid, refundId, {
      ...refund,
      amount: 50_000,
      destination: { kind: 'account', id: accId },
    });
    expect((await serverCard(cardId)).cachedDebt).toBe(300_000);
    expect((await serverAccount(accId)).cachedBalance).toBe(1_050_000);

    await deleteTransaction(uid, refundId);
    expect((await serverCard(cardId)).cachedDebt).toBe(300_000);
    expect((await serverAccount(accId)).cachedBalance).toBe(1_000_000);
  });

  it('una devolución con aumentos de presupuesto se rechaza y no escribe nada', async () => {
    const cardId = await createCard(uid, {
      name: 'Mastercard',
      creditLimit: 5_000_000,
      initialDebt: 300_000,
    });

    await expect(
      createTransaction(
        uid,
        draft({
          type: 'income',
          categoryId: null,
          amount: 35_000,
          destination: { kind: 'card', id: cardId },
          budgetBoosts: [{ budgetId: 'b-1', month: '2026-12', amount: 10_000 }],
        }),
      ),
    ).rejects.toThrow(/budget_boosts_forbidden_on_card_refund/);
    expect((await serverCard(cardId)).cachedDebt).toBe(300_000);
  });
});

// Tests de INTEGRACIÓN de "Recalcular saldos" (Etapa 2, PR 6) contra el Firebase Emulator Suite: vista
// previa sin escribir, corrección con respaldo, semilla en divisa deducida para cuentas viejas y la
// relectura dentro de la transacción (si algo cambió desde la vista previa, no se escribe nada).
//
// Cómo correr: `npm run test:int` con el emulador ya arriba (`npm run emulators`). Sin emulador, se salta.
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { deleteField, doc, getDocFromServer, updateDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { accountsCol } from '../collections';
import { createAccount } from '../accountRepository';
import { createTransaction } from '../transactionService';
import {
  StaleRecalculationError,
  applyRecalculation,
  previewRecalculation,
} from '../recalculationService';
import { nowTimestamp } from '../../lib/date';
import type { Account, TransactionDraft } from '../../domain/types';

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

const expense = (accountId: string, amount: number): TransactionDraft =>
  draft({ amount, source: { kind: 'account', id: accountId } });

const usdIncome = (accountId: string, foreignAmount: number): TransactionDraft =>
  draft({
    type: 'income',
    amount: foreignAmount * 4_000,
    categoryId: null,
    destination: { kind: 'account', id: accountId },
    foreignCurrency: 'USD',
    foreignAmount,
  });

describe.skipIf(!ENABLED)('recalculationService (integración con emulador)', () => {
  let uid: string;

  beforeAll(async () => {
    const email = `int-recalc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.com`;
    await allowEmail(email);
    const cred = await createUserWithEmailAndPassword(auth!, email, 'test1234');
    uid = cred.user.uid;
  });

  const accountRef = (id: string) => doc(accountsCol(uid), id);
  const serverAccount = async (id: string): Promise<Account> => {
    const data = (await getDocFromServer(accountRef(id))).data();
    if (!data) throw new Error(`La cuenta ${id} no existe`);
    return data;
  };
  /** Desfasa una caché a propósito, como lo haría un bug: escribe el campo sin movimiento. */
  const corrupt = (id: string, fields: Record<string, unknown>) =>
    updateDoc(doc(db!, accountsCol(uid).path, id), fields);

  it('la vista previa muestra el desfase sin escribir; aplicar lo corrige y guarda respaldo', async () => {
    const accId = await createAccount(uid, {
      name: 'Banco',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    await createTransaction(uid, expense(accId, 50_000)); // 950.000
    await corrupt(accId, { cachedBalance: 900_000 });

    const preview = await previewRecalculation(uid);
    const change = preview.plan.changes.find((c) => c.entity.id === accId);
    expect(change).toMatchObject({ current: 900_000, correct: 950_000, currency: null });
    expect((await serverAccount(accId)).cachedBalance).toBe(900_000); // la vista previa no escribe

    await applyRecalculation(uid, preview.plan);
    expect((await serverAccount(accId)).cachedBalance).toBe(950_000);

    const userDoc = await getDocFromServer(doc(db!, 'users', uid));
    const backup = userDoc.data()?.recalculationBackup as {
      entries: Array<{ kind: string; id: string; before: Record<string, unknown> }>;
    };
    expect(backup.entries).toContainEqual(
      expect.objectContaining({
        kind: 'account',
        id: accId,
        before: expect.objectContaining({ cachedBalance: 900_000 }),
      }),
    );
  });

  it('una cuenta en divisa vieja: el primer recálculo guarda su semilla y el siguiente corrige el monto', async () => {
    const accId = await createAccount(uid, {
      name: 'Global66',
      type: 'savings',
      initialBalance: 400_000,
      foreignCurrency: 'USD',
      foreignAmount: 100,
    });
    await corrupt(accId, { initialForeignAmount: deleteField() }); // como una cuenta de antes del PR 6
    await createTransaction(uid, usdIncome(accId, 50)); // 150 USD

    const first = await previewRecalculation(uid);
    expect(first.plan.changes.filter((c) => c.entity.id === accId)).toEqual([]);
    await applyRecalculation(uid, first.plan);
    expect((await serverAccount(accId)).initialForeignAmount).toBe(100);

    await corrupt(accId, { foreignAmount: 140 });
    const second = await previewRecalculation(uid);
    expect(second.plan.changes.find((c) => c.entity.id === accId)).toMatchObject({
      currency: 'USD',
      current: 140,
      correct: 150,
    });
    await applyRecalculation(uid, second.plan);
    expect((await serverAccount(accId)).foreignAmount).toBe(150);
  });

  it('si un saldo cambió después de la vista previa, no escribe nada y pide repetir', async () => {
    const accId = await createAccount(uid, {
      name: 'Carrera',
      type: 'savings',
      initialBalance: 500_000,
    });
    await corrupt(accId, { cachedBalance: 480_000 });
    const preview = await previewRecalculation(uid);

    await createTransaction(uid, expense(accId, 10_000)); // otro movimiento entre medias: 470.000

    await expect(applyRecalculation(uid, preview.plan)).rejects.toBeInstanceOf(
      StaleRecalculationError,
    );
    expect((await serverAccount(accId)).cachedBalance).toBe(470_000); // intacta

    // Repetir la vista previa ve el estado nuevo y corrige: 500.000 − 10.000.
    const again = await previewRecalculation(uid);
    await applyRecalculation(uid, again.plan);
    expect((await serverAccount(accId)).cachedBalance).toBe(490_000);
  });

  it('la vista previa lista un pago de un fijo que ya no existe', async () => {
    const accId = await createAccount(uid, { name: 'Fijos', type: 'savings', initialBalance: 0 });
    const txnId = await createTransaction(uid, {
      ...expense(accId, 20_000),
      fixedMonthlyId: 'fijo-que-no-existe',
    });
    const preview = await previewRecalculation(uid);
    expect(preview.audit.orphanPayments).toContainEqual(
      expect.objectContaining({
        fixedMonthlyId: 'fijo-que-no-existe',
        reason: 'fixed_missing',
        payment: expect.objectContaining({ id: txnId }),
      }),
    );
  });
});

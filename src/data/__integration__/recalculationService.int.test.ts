// Tests de INTEGRACIÓN de "Recalcular saldos" (Etapa 2, PR 6) contra el Firebase Emulator Suite: vista
// previa sin escribir, corrección con respaldo, semilla en divisa deducida para cuentas viejas y la
// relectura dentro de la transacción (si algo cambió desde la vista previa, no se escribe nada).
//
// Cómo correr: `npm run test:int` con el emulador ya arriba (`npm run emulators`). Sin emulador, se salta.
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { deleteDoc, deleteField, doc, getDocFromServer, updateDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { FIRESTORE_EMULATOR_HOST } from '../emulatorPorts';
import { accountsCol, cardsCol, loansCol } from '../collections';
import { createAccount } from '../accountRepository';
import { createCard } from '../cardRepository';
import { createLoan } from '../loanRepository';
import { createTransaction } from '../transactionService';
import { applyRecalculation, previewRecalculation } from '../recalculationService';
import { nowTimestamp } from '../../lib/date';
import type { Account, CreditCard, Loan, TransactionDraft } from '../../domain/types';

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
  const serverCard = async (id: string): Promise<CreditCard> => {
    const data = (await getDocFromServer(doc(cardsCol(uid), id))).data();
    if (!data) throw new Error(`La tarjeta ${id} no existe`);
    return data;
  };
  const serverLoan = async (id: string): Promise<Loan> => {
    const data = (await getDocFromServer(doc(loansCol(uid), id))).data();
    if (!data) throw new Error(`El crédito ${id} no existe`);
    return data;
  };
  /** Desfasa una caché a propósito, como lo haría un bug: escribe el campo sin movimiento. */
  const corruptAt = (path: string, id: string, fields: Record<string, unknown>) =>
    updateDoc(doc(db!, path, id), fields);
  const corrupt = (id: string, fields: Record<string, unknown>) =>
    corruptAt(accountsCol(uid).path, id, fields);
  const corruptCard = (id: string, fields: Record<string, unknown>) =>
    corruptAt(cardsCol(uid).path, id, fields);
  const corruptLoan = (id: string, fields: Record<string, unknown>) =>
    corruptAt(loansCol(uid).path, id, fields);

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

    expect(await applyRecalculation(uid, preview.plan)).toBe('applied');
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

    expect(await applyRecalculation(uid, preview.plan)).toBe('stale');
    expect((await serverAccount(accId)).cachedBalance).toBe(470_000); // intacta

    // Repetir la vista previa ve el estado nuevo y corrige: 500.000 − 10.000.
    const again = await previewRecalculation(uid);
    await applyRecalculation(uid, again.plan);
    expect((await serverAccount(accId)).cachedBalance).toBe(490_000);
  });

  it('una tarjeta vieja: guarda sus semillas y después corrige la deuda en pesos y en divisa', async () => {
    const cardId = await createCard(uid, {
      name: 'Visa',
      creditLimit: 5_000_000,
      initialDebt: 100_000,
    });
    const card = { kind: 'card', id: cardId } as const;
    // Una compra en dólares solo mueve el pool en USD de la tarjeta (20 USD); la deuda en pesos no.
    await createTransaction(
      uid,
      draft({ amount: 80_000, source: card, foreignCurrency: 'USD', foreignAmount: 20 }),
    );
    // Como una tarjeta de antes de guardar semillas.
    await corruptCard(cardId, { initialDebt: deleteField(), initialForeignDebts: deleteField() });

    const backupOnServer = async () =>
      (await getDocFromServer(doc(db!, 'users', uid))).data()?.recalculationBackup as {
        at: unknown;
        entries: Array<{ kind: string; id: string; before: Record<string, unknown> }>;
      };
    const backupBefore = await backupOnServer();

    const first = await previewRecalculation(uid);
    expect(first.plan.changes).toEqual([]); // solo hay semillas por guardar
    expect(await applyRecalculation(uid, first.plan)).toBe('applied');
    // Guardar solo semillas no pisa el respaldo del recálculo anterior.
    expect(await backupOnServer()).toEqual(backupBefore);
    const seeded = await serverCard(cardId);
    expect(seeded.initialDebt).toBe(100_000);
    expect(seeded.initialForeignDebts).toEqual({}); // 20 USD de deuda − 20 USD de movimientos
    expect(seeded.cachedDebt).toBe(100_000);
    expect(seeded.foreignDebts).toEqual({ USD: 20 });

    await corruptCard(cardId, { cachedDebt: 90_000, foreignDebts: { USD: 15 } });
    const second = await previewRecalculation(uid);
    expect(second.plan.changes.filter((c) => c.entity.id === cardId)).toEqual([
      expect.objectContaining({
        measure: 'debt',
        currency: null,
        current: 90_000,
        correct: 100_000,
      }),
      expect.objectContaining({ measure: 'debt', currency: 'USD', current: 15, correct: 20 }),
    ]);
    expect(await applyRecalculation(uid, second.plan)).toBe('applied');
    const fixed = await serverCard(cardId);
    expect(fixed.cachedDebt).toBe(100_000);
    expect(fixed.foreignDebts).toEqual({ USD: 20 });

    // El respaldo guarda solo el último recálculo: reemplaza al anterior, no se acumula.
    const backup = await backupOnServer();
    expect(backup.at).toBeTruthy();
    expect(backup.entries).toEqual([
      expect.objectContaining({
        kind: 'card',
        id: cardId,
        before: expect.objectContaining({ cachedDebt: 90_000, foreignDebts: { USD: 15 } }),
      }),
    ]);
  });

  it('un crédito viejo: guarda su semilla y después corrige el saldo por pagar', async () => {
    const accId = await createAccount(uid, {
      name: 'Paga',
      type: 'savings',
      initialBalance: 900_000,
    });
    const loanId = await createLoan(uid, {
      name: 'Carro',
      originalAmount: 8_000_000,
      currentBalance: 5_000_000,
      monthlyPayment: 500_000,
    });
    await createTransaction(
      uid,
      draft({
        type: 'debt_payment',
        amount: 500_000,
        categoryId: null,
        source: { kind: 'account', id: accId },
        destination: { kind: 'loan', id: loanId },
      }),
    ); // 4.500.000
    await corruptLoan(loanId, { seedBalance: deleteField() });

    const first = await previewRecalculation(uid);
    expect(first.plan.changes.filter((c) => c.entity.id === loanId)).toEqual([]);
    expect(await applyRecalculation(uid, first.plan)).toBe('applied');
    expect((await serverLoan(loanId)).seedBalance).toBe(5_000_000);

    await corruptLoan(loanId, { cachedBalance: 4_400_000 });
    const second = await previewRecalculation(uid);
    expect(second.plan.changes.find((c) => c.entity.id === loanId)).toMatchObject({
      current: 4_400_000,
      correct: 4_500_000,
    });
    expect(await applyRecalculation(uid, second.plan)).toBe('applied');
    expect((await serverLoan(loanId)).cachedBalance).toBe(4_500_000);
  });

  it('si una entidad se borró después de la vista previa, no escribe nada y pide repetir', async () => {
    const keepId = await createAccount(uid, {
      name: 'Sigue',
      type: 'savings',
      initialBalance: 300_000,
    });
    const goneId = await createAccount(uid, {
      name: 'Se va',
      type: 'savings',
      initialBalance: 200_000,
    });
    await corrupt(keepId, { cachedBalance: 250_000 });
    await corrupt(goneId, { cachedBalance: 150_000 });
    const preview = await previewRecalculation(uid);

    await deleteDoc(accountRef(goneId));

    expect(await applyRecalculation(uid, preview.plan)).toBe('stale');
    expect((await serverAccount(keepId)).cachedBalance).toBe(250_000); // nada a medias

    const again = await previewRecalculation(uid);
    expect(await applyRecalculation(uid, again.plan)).toBe('applied');
    expect((await serverAccount(keepId)).cachedBalance).toBe(300_000);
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

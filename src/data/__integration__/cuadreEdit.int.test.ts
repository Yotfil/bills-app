// Tests de INTEGRACIÓN de la Etapa 2, PR 10 (D5) contra el Firebase Emulator Suite: el motivo de un
// cuadre (`cuadre`) se guarda, pasa las reglas, se conserva o se limpia al editar, y un costo del banco
// con origen en un crédito sube su saldo y se revierte al borrar.
//
// Cómo correr: `npm run test:int` con el emulador ya arriba (`npm run emulators`). Sin emulador, se salta.
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { doc, getDocFromServer } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { FIRESTORE_EMULATOR_HOST } from '../emulatorPorts';
import { loansCol, transactionsCol } from '../collections';
import { createAccount } from '../accountRepository';
import { createLoan } from '../loanRepository';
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

/** Intereses que atrapó el cuadre de un crédito: un gasto en "Costos del banco" con origen en él. */
const bankCost = (loanId: string, partial: Partial<TransactionDraft> = {}) =>
  ({
    date: nowTimestamp(),
    concept: 'Costos del banco',
    type: 'expense',
    amount: 150_000,
    categoryId: 'cat-banco',
    source: { kind: 'loan', id: loanId },
    destination: null,
    adjustmentDirection: null,
    tags: [],
    note: null,
    fixedMonthlyId: null,
    periodMonth: null,
    cuadre: 'bank_cost',
    ...partial,
  }) satisfies TransactionDraft;

describe.skipIf(!ENABLED)('motivo del cuadre (integración con emulador)', () => {
  let uid: string;

  beforeAll(async () => {
    const email = `int-pr10-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.com`;
    await allowEmail(email);
    const cred = await createUserWithEmailAndPassword(auth!, email, 'test1234');
    uid = cred.user.uid;
  });

  const serverLoan = async (id: string) => (await getDocFromServer(doc(loansCol(uid), id))).data()!;
  const serverTxn = async (id: string) =>
    (await getDocFromServer(doc(transactionsCol(uid), id))).data()!;

  it('un costo del banco de un crédito sube su saldo, conserva el motivo al editar y se revierte al borrar', async () => {
    const loanId = await createLoan(uid, {
      name: 'Crédito cuadre',
      originalAmount: 20_000_000,
      currentBalance: 10_000_000,
      monthlyPayment: 1_400_000,
      annualRate: null,
    });

    const txnId = await createTransaction(uid, bankCost(loanId));
    expect((await serverLoan(loanId)).cachedBalance).toBe(10_150_000);
    expect((await serverTxn(txnId)).cuadre).toBe('bank_cost');

    // Cambiar la nota y el monto conserva el motivo (el draft lo trae).
    await editTransaction(uid, txnId, bankCost(loanId, { amount: 120_000, note: 'extracto' }));
    expect((await serverLoan(loanId)).cachedBalance).toBe(10_120_000);
    expect((await serverTxn(txnId)).cuadre).toBe('bank_cost');

    await deleteTransaction(uid, txnId);
    expect((await serverLoan(loanId)).cachedBalance).toBe(10_000_000);
  });

  it('al editar, un draft sin motivo lo limpia del documento', async () => {
    const accId = await createAccount(uid, {
      name: 'Cuenta cuadre',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const fromAccount = { ...bankCost('x'), source: { kind: 'account' as const, id: accId } };
    const txnId = await createTransaction(uid, { ...fromAccount, cuadre: 'unrecorded_expense' });
    const { cuadre: _cuadre, ...withoutCuadre } = fromAccount;
    await editTransaction(uid, txnId, withoutCuadre);
    expect((await serverTxn(txnId)).cuadre).toBeNull();
  });
});

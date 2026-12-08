// Tests de INTEGRACIÓN de la Etapa 2, PR 9 (D1) contra el Firebase Emulator Suite, que carga
// `firestore.rules`: la cuota de un crédito se parte al pagar. Un solo abono: la cuenta baja la cuota
// completa y el crédito solo el capital (cuota − intereses − seguro). Editar y borrar lo revierten con
// el mismo capital, y el auto-pago calcula los intereses con el crédito que lee del servidor. Las
// reglas no cambian en este PR.
//
// Cómo correr: `npm run test:int` con el emulador ya arriba (`npm run emulators`). Sin emulador, se salta.
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { doc, getDocFromServer } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { FIRESTORE_EMULATOR_HOST } from '../emulatorPorts';
import { accountsCol, fixedMonthlyCol, loansCol, transactionsCol } from '../collections';
import { createAccount } from '../accountRepository';
import { archiveLoan, createLoan } from '../loanRepository';
import { create, getById, hardDelete } from '../crud';
import { autoPayFixed, payFixed, revertFixedPayment } from '../fixedMonthlyRepository';
import { createTransaction, deleteTransaction, editTransaction } from '../transactionService';
import { nowTimestamp } from '../../lib/date';
import type { CreateInput } from '../crud';
import type { FixedObligationMonthly, Loan, TransactionDraft } from '../../domain/types';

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

const loanPayment = (accId: string, loanId: string, partial: Partial<TransactionDraft> = {}) =>
  ({
    date: nowTimestamp(),
    concept: 'Cuota AV Villas',
    type: 'debt_payment',
    amount: 1_400_000,
    categoryId: null,
    source: { kind: 'account', id: accId },
    destination: { kind: 'loan', id: loanId },
    adjustmentDirection: null,
    tags: [],
    note: null,
    fixedMonthlyId: null,
    periodMonth: null,
    ...partial,
  }) satisfies TransactionDraft;

describe.skipIf(!ENABLED)('intereses y seguro de un crédito (integración con emulador)', () => {
  let uid: string;

  beforeAll(async () => {
    const email = `int-pr9-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.com`;
    await allowEmail(email);
    const cred = await createUserWithEmailAndPassword(auth!, email, 'test1234');
    uid = cred.user.uid;
  });

  const serverAccount = async (id: string) =>
    (await getDocFromServer(doc(accountsCol(uid), id))).data()!;
  const serverLoan = async (id: string) => (await getDocFromServer(doc(loansCol(uid), id))).data()!;
  const serverTxn = async (id: string) =>
    (await getDocFromServer(doc(transactionsCol(uid), id))).data()!;

  /** Cuenta con 5.000.000 y crédito de 10.000.000 al 24 % anual con 30.000 de seguro. */
  const seed = async (name: string) => {
    const accId = await createAccount(uid, {
      name: `Cuenta ${name}`,
      type: 'savings',
      initialBalance: 5_000_000,
    });
    const loanId = await createLoan(uid, {
      name: `Crédito ${name}`,
      originalAmount: 20_000_000,
      currentBalance: 10_000_000,
      monthlyPayment: 1_400_000,
      annualRate: 0.24,
      monthlyInsurance: 30_000,
    });
    return { accId, loanId };
  };

  /** La cuota del crédito en el mes (fijo de abono), con día de cobro si se pide. */
  const seedCuota = async (accId: string, loanId: string, autoPayDay?: number) => {
    const input: CreateInput<FixedObligationMonthly> = {
      month: '2026-07',
      templateId: `tpl-${loanId}`,
      name: 'Préstamos AV Villas',
      budgetedAmount: 1_400_000,
      categoryId: 'cat-test',
      payKind: 'debt_payment',
      debtTargetId: loanId,
      consumesBudget: false,
      paymentMethod: { kind: 'account', id: accId },
      status: 'pending',
      paidAmount: null,
      transactionId: null,
      allocatedAt: null,
      paidAt: null,
      ...(autoPayDay ? { autoPayDay } : {}),
    };
    const id = await create(fixedMonthlyCol(uid), input);
    return (await getById(fixedMonthlyCol(uid), id))!;
  };

  it('el abono baja la cuenta completa y el crédito solo el capital; editar y borrar lo revierten', async () => {
    const { accId, loanId } = await seed('abono');

    const txnId = await createTransaction(
      uid,
      loanPayment(accId, loanId, { financeCost: 230_000 }),
    );
    expect((await serverAccount(accId)).cachedBalance).toBe(3_600_000);
    expect((await serverLoan(loanId)).cachedBalance).toBe(8_830_000);

    // Corregir los intereses con el extracto mueve solo el crédito.
    await editTransaction(uid, txnId, loanPayment(accId, loanId, { financeCost: 215_000 }));
    expect((await serverAccount(accId)).cachedBalance).toBe(3_600_000);
    expect((await serverLoan(loanId)).cachedBalance).toBe(8_815_000);

    // Quitarlos (el draft ya no los lleva) los borra del documento: todo el abono pasa a capital.
    await editTransaction(uid, txnId, loanPayment(accId, loanId));
    expect((await serverTxn(txnId)).financeCost).toBeNull();
    expect((await serverLoan(loanId)).cachedBalance).toBe(8_600_000);

    // Borrar revierte con el mismo capital que se aplicó: todo vuelve a la semilla.
    await deleteTransaction(uid, txnId);
    expect((await serverAccount(accId)).cachedBalance).toBe(5_000_000);
    expect((await serverLoan(loanId)).cachedBalance).toBe(10_000_000);
  });

  it('pagar el fijo de la cuota guarda los intereses y el crédito baja solo el capital', async () => {
    const { accId, loanId } = await seed('fijo');
    const cuota = await seedCuota(accId, loanId);

    await payFixed(uid, cuota, {
      amount: 1_400_000,
      paymentMethod: cuota.paymentMethod,
      debtTarget: { kind: 'loan', id: loanId },
      financeCost: 230_000,
    });

    const paid = (await getById(fixedMonthlyCol(uid), cuota.id))!;
    expect(paid.status).toBe('paid');
    expect(paid.paidAmount).toBe(1_400_000); // el fijo se pagó completo
    expect((await serverTxn(paid.transactionId!)).financeCost).toBe(230_000);
    expect((await serverAccount(accId)).cachedBalance).toBe(3_600_000);
    expect((await serverLoan(loanId)).cachedBalance).toBe(8_830_000);
  });

  it('deshacer el pago de la cuota devuelve la cuenta completa y al crédito solo el capital', async () => {
    const { accId, loanId } = await seed('deshacer');
    const cuota = await seedCuota(accId, loanId);
    await payFixed(uid, cuota, {
      amount: 1_400_000,
      paymentMethod: cuota.paymentMethod,
      debtTarget: { kind: 'loan', id: loanId },
      financeCost: 230_000,
    });
    const paid = (await getById(fixedMonthlyCol(uid), cuota.id))!;

    await revertFixedPayment(uid, paid);

    const pending = (await getById(fixedMonthlyCol(uid), cuota.id))!;
    expect(pending.status).toBe('pending');
    expect(pending.transactionId).toBeNull();
    // Todo vuelve a la semilla: si devolviera la cuota entera, el crédito quedaría en 10.230.000.
    expect((await serverAccount(accId)).cachedBalance).toBe(5_000_000);
    expect((await serverLoan(loanId)).cachedBalance).toBe(10_000_000);
  });

  it('el auto-pago calcula los intereses con el saldo del crédito en el servidor', async () => {
    const { accId, loanId } = await seed('auto');
    const cuota = await seedCuota(accId, loanId, 1);
    const serverCopy = (await getById(loansCol(uid), loanId))!;
    // La copia del dispositivo está vieja (otro saldo, sin seguro): el cálculo no debe usarla.
    const staleLoan: Loan = { ...serverCopy, cachedBalance: 1_000_000, monthlyInsurance: 0 };
    const options = {
      todayDay: 28,
      daysInMonth: 31,
      context: {
        accounts: [(await getById(accountsCol(uid), accId))!],
        cards: [],
        loans: [staleLoan],
      },
    };

    expect(await autoPayFixed(uid, cuota.id, options)).toBe('paid');

    const paid = (await getById(fixedMonthlyCol(uid), cuota.id))!;
    // 10.000.000 × 0,24 / 12 = 200.000 de intereses + 30.000 de seguro.
    expect((await serverTxn(paid.transactionId!)).financeCost).toBe(230_000);
    expect((await serverAccount(accId)).cachedBalance).toBe(3_600_000);
    expect((await serverLoan(loanId)).cachedBalance).toBe(8_830_000);
  });

  it('el auto-pago salta la cuota si el crédito ya está archivado en el servidor', async () => {
    const { accId, loanId } = await seed('archivado');
    const cuota = await seedCuota(accId, loanId, 1);
    const activeCopy = (await getById(loansCol(uid), loanId))!;
    await archiveLoan(uid, loanId);
    const options = {
      todayDay: 28,
      daysInMonth: 31,
      context: {
        accounts: [(await getById(accountsCol(uid), accId))!],
        cards: [],
        loans: [activeCopy], // el dispositivo aún lo ve activo
      },
    };

    expect(await autoPayFixed(uid, cuota.id, options)).toBe('debt_target_unavailable');
    expect((await getById(fixedMonthlyCol(uid), cuota.id))!.status).toBe('pending');
    expect((await serverAccount(accId)).cachedBalance).toBe(5_000_000);
  });

  it('el auto-pago salta la cuota si el crédito ya no existe en el servidor', async () => {
    const { accId, loanId } = await seed('borrado');
    const cuota = await seedCuota(accId, loanId, 1);
    const localCopy = (await getById(loansCol(uid), loanId))!;
    await hardDelete(loansCol(uid), loanId);
    const options = {
      todayDay: 28,
      daysInMonth: 31,
      context: {
        accounts: [(await getById(accountsCol(uid), accId))!],
        cards: [],
        loans: [localCopy], // el dispositivo aún lo tiene
      },
    };

    expect(await autoPayFixed(uid, cuota.id, options)).toBe('debt_target_unavailable');
    expect((await getById(fixedMonthlyCol(uid), cuota.id))!.status).toBe('pending');
    expect((await serverAccount(accId)).cachedBalance).toBe(5_000_000);
  });
});

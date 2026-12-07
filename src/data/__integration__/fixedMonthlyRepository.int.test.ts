// Tests de INTEGRACIÓN de payFixed contra el Firebase Emulator Suite (CLAUDE.md §5.3, §9.3).
// Validan que pagar un fijo escribe el movimiento, el efecto en el saldo y la marca de pagado
// en UN commit atómico (writeBatch), incluido el caso offline (el commit se encola sin red).
//
// Cómo correr: `npm run test:int` (requiere el emulador YA arriba: `npm run emulators`).
// La suite se SALTA sola si no está en modo emulador o el emulador no responde.
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import {
  disableNetwork,
  doc,
  enableNetwork,
  getDoc,
  getDocs,
  query,
  where,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { accountsCol, fixedMonthlyCol, transactionsCol } from '../collections';
import { createAccount } from '../accountRepository';
import { create, getById } from '../crud';
import {
  autoPayFixed,
  clearFixedMonthly,
  deleteFixedMonthly,
  payFixed,
} from '../fixedMonthlyRepository';
import { editTransaction } from '../transactionService';
import { toDateInputValue } from '../../lib/date';
import type { CreateInput } from '../crud';
import type { FixedObligationMonthly } from '../../domain/types';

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

// Solo corren en modo emulador Y con el emulador arriba (si no, se saltan).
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

describe.skipIf(!ENABLED)('payFixed (integración con emulador)', () => {
  let uid: string;

  beforeAll(async () => {
    const email = `int-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.com`;
    await allowEmail(email);
    const cred = await createUserWithEmailAndPassword(auth!, email, 'test1234');
    uid = cred.user.uid;
  });

  const fixedDraft = (
    accId: string,
    amount: number,
    month: string,
  ): CreateInput<FixedObligationMonthly> => ({
    month,
    templateId: 'tpl-test',
    name: 'Arriendo test',
    budgetedAmount: amount,
    categoryId: 'cat-test',
    payKind: 'expense',
    debtTargetId: null,
    consumesBudget: false,
    paymentMethod: { kind: 'account', id: accId },
    status: 'pending',
    paidAmount: null,
    transactionId: null,
    allocatedAt: null,
    paidAt: null,
  });

  /** Crea la instancia mensual y la relee (payFixed recibe el objeto de dominio con su id). */
  const seedFixed = async (
    accId: string,
    amount: number,
    month = '2026-07',
  ): Promise<FixedObligationMonthly> => {
    const id = await create(fixedMonthlyCol(uid), fixedDraft(accId, amount, month));
    const fixed = await getById(fixedMonthlyCol(uid), id);
    if (!fixed) throw new Error('No se pudo sembrar el fijo de prueba');
    return fixed;
  };

  const balanceOf = async (accId: string): Promise<number> => {
    const snap = await getDoc(doc(accountsCol(uid), accId));
    return snap.data()?.cachedBalance ?? NaN;
  };

  it('crea el movimiento, baja el saldo y enlaza el fijo (todo o nada)', async () => {
    const accId = await createAccount(uid, {
      name: 'Pago',
      type: 'savings',
      initialBalance: 2_000_000,
    });
    const fixed = await seedFixed(accId, 1_650_000);

    await payFixed(uid, fixed, {
      amount: 1_600_000, // monto REAL distinto al presupuestado (§5.3)
      paymentMethod: fixed.paymentMethod,
    });

    // El fijo quedó pagado con el monto real y enlazado al movimiento.
    const paid = await getById(fixedMonthlyCol(uid), fixed.id);
    expect(paid?.status).toBe('paid');
    expect(paid?.paidAmount).toBe(1_600_000);
    expect(paid?.transactionId).toBeTruthy();

    // El movimiento existe, apunta de vuelta al fijo, y el saldo bajó por el monto real.
    const txnSnap = await getDoc(doc(transactionsCol(uid), paid!.transactionId!));
    expect(txnSnap.exists()).toBe(true);
    expect(txnSnap.data()?.fixedMonthlyId).toBe(fixed.id);
    expect(await balanceOf(accId)).toBe(400_000);
  });

  it('editar el monto del movimiento del pago actualiza el monto pagado del fijo', async () => {
    const accId = await createAccount(uid, {
      name: 'Pago editado',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const fixed = await seedFixed(accId, 230_000);
    await payFixed(uid, fixed, { amount: 230_000, paymentMethod: fixed.paymentMethod });
    const paid = await getById(fixedMonthlyCol(uid), fixed.id);
    const txnId = paid!.transactionId!;
    const txn = await getById(transactionsCol(uid), txnId);

    // La factura llegó por menos: se corrige el movimiento desde el Registro.
    const { id: _id, createdAt: _c, updatedAt: _u, schemaVersion: _s, ...draft } = txn!;
    await editTransaction(uid, txnId, { ...draft, amount: 215_000 });

    const edited = await getById(fixedMonthlyCol(uid), fixed.id);
    expect(edited?.status).toBe('paid');
    expect(edited?.transactionId).toBe(txnId);
    expect(edited?.paidAmount).toBe(215_000);
    expect(await balanceOf(accId)).toBe(785_000);
  });

  // D11 (plan Etapa 2): las limpiezas no tocan los pagados. Antes, "Vaciar mes" y "Eliminar"
  // borraban el fijo pagado Y su movimiento, devolviendo la plata a la cuenta.
  it('vaciar el mes quita los no pagados y conserva el pagado con su movimiento', async () => {
    const month = '2026-08';
    const accId = await createAccount(uid, {
      name: 'Vaciar',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const pending = await seedFixed(accId, 50_000, month);
    const toPay = await seedFixed(accId, 200_000, month);
    await payFixed(uid, toPay, { amount: 200_000, paymentMethod: toPay.paymentMethod });

    const removed = await clearFixedMonthly(uid, month);

    expect(removed).toBe(1);
    expect(await getById(fixedMonthlyCol(uid), pending.id)).toBeNull();
    const paid = await getById(fixedMonthlyCol(uid), toPay.id);
    expect(paid?.status).toBe('paid');
    const txnSnap = await getDoc(doc(transactionsCol(uid), paid!.transactionId!));
    expect(txnSnap.exists()).toBe(true);
    expect(await balanceOf(accId)).toBe(800_000); // el pago sigue descontado
  });

  it('eliminar un fijo pagado se rechaza y no toca su movimiento ni el saldo', async () => {
    const accId = await createAccount(uid, {
      name: 'Eliminar pagado',
      type: 'savings',
      initialBalance: 500_000,
    });
    const fixed = await seedFixed(accId, 120_000, '2026-09');
    await payFixed(uid, fixed, { amount: 120_000, paymentMethod: fixed.paymentMethod });
    const paid = await getById(fixedMonthlyCol(uid), fixed.id);

    await expect(deleteFixedMonthly(uid, paid!)).rejects.toThrow();

    expect((await getById(fixedMonthlyCol(uid), fixed.id))?.status).toBe('paid');
    const txnSnap = await getDoc(doc(transactionsCol(uid), paid!.transactionId!));
    expect(txnSnap.exists()).toBe(true);
    expect(await balanceOf(accId)).toBe(380_000);
  });

  // Caso OFFLINE: payFixed no hace lecturas, así que su ÚNICO commit (movimiento + marca de
  // pagado) se encola sin red y aterriza completo al reconectar — nunca "a medias".
  it('OFFLINE: el pago se encola completo y sincroniza al reconectar', async () => {
    const accId = await createAccount(uid, {
      name: 'PagoOff',
      type: 'savings',
      initialBalance: 500_000,
    });
    const fixed = await seedFixed(accId, 100_000);

    await disableNetwork(db!);
    const pending = payFixed(uid, fixed, {
      amount: 100_000,
      paymentMethod: fixed.paymentMethod,
    });
    let rejectedOffline = false;
    void pending.catch(() => {
      rejectedOffline = true;
    });
    await new Promise((r) => setTimeout(r, 300));
    expect(rejectedOffline).toBe(false); // el commit queda pendiente, no rechaza

    await enableNetwork(db!);
    await pending; // ack del servidor al reconectar

    const paid = await getById(fixedMonthlyCol(uid), fixed.id);
    expect(paid?.status).toBe('paid');
    expect(paid?.transactionId).toBeTruthy();
    expect(await balanceOf(accId)).toBe(400_000);
  }, 20_000);

  // Etapa 2, PR 3 (causa 3): dos auto-pagos del mismo fijo a la vez (dos dispositivos o dos pestañas)
  // crean UN solo movimiento: la transacción relee el fijo y la segunda lo ve ya pagado.
  const movementsOf = async (fixedId: string) =>
    (await getDocs(query(transactionsCol(uid), where('fixedMonthlyId', '==', fixedId)))).size;

  it('dos auto-pagos simultáneos del mismo fijo crean un solo movimiento', async () => {
    const accId = await createAccount(uid, {
      name: 'Auto',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const fixed = await seedFixed(accId, 100_000);

    const results = await Promise.all([
      autoPayFixed(uid, fixed.id, null),
      autoPayFixed(uid, fixed.id, null),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
    const paid = await getById(fixedMonthlyCol(uid), fixed.id);
    expect(paid?.status).toBe('paid');
    expect(paid?.autoPaidAt).toBeTruthy();
    expect(await movementsOf(fixed.id)).toBe(1);
    expect(await balanceOf(accId)).toBe(900_000);
  });

  it('el auto-pago no hace nada si el fijo ya se pagó a mano', async () => {
    const accId = await createAccount(uid, {
      name: 'Auto ya pagado',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const fixed = await seedFixed(accId, 100_000);
    await payFixed(uid, fixed, { amount: 100_000, paymentMethod: fixed.paymentMethod });

    expect(await autoPayFixed(uid, fixed.id, null)).toBe(false);
    expect(await movementsOf(fixed.id)).toBe(1);
    expect(await balanceOf(accId)).toBe(900_000);
  });

  // D9: el auto-pago se fecha el día de cobro, no el día en que se abre la app.
  it('el auto-pago queda con la fecha del día de cobro', async () => {
    const accId = await createAccount(uid, {
      name: 'Auto fecha',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const id = await create(fixedMonthlyCol(uid), {
      ...fixedDraft(accId, 50_000, '2026-07'),
      autoPayDay: 3,
    });

    await autoPayFixed(uid, id, null);

    const paid = await getById(fixedMonthlyCol(uid), id);
    const txn = await getById(transactionsCol(uid), paid!.transactionId!);
    expect(toDateInputValue(txn!.date)).toBe('2026-07-03');
  });

  // Etapa 2, PR 3: los fijos son en pesos. Desde una cuenta en dólares, o una que ya no existe, el pago
  // se rechaza sin escribir nada (antes quedaba en pesos sobre la cuenta en dólares).
  it('pagar un fijo desde una cuenta en dólares se rechaza y no escribe nada', async () => {
    const usdId = await createAccount(uid, {
      name: 'Global66',
      type: 'savings',
      initialBalance: 400_000,
      foreignCurrency: 'USD',
      foreignAmount: 100,
    });
    const fixed = await seedFixed(usdId, 50_000);

    await expect(
      payFixed(uid, fixed, { amount: 50_000, paymentMethod: fixed.paymentMethod }),
    ).rejects.toThrow(/Global66 es una cuenta en USD/);
    await expect(autoPayFixed(uid, fixed.id, null)).rejects.toThrow(/cuenta en USD/);

    expect((await getById(fixedMonthlyCol(uid), fixed.id))?.status).toBe('pending');
    expect(await movementsOf(fixed.id)).toBe(0);
    expect(await balanceOf(usdId)).toBe(400_000);
  });

  it('pagar un fijo desde una cuenta que ya no existe se rechaza', async () => {
    const fixed = await seedFixed('cuenta-borrada', 50_000);

    await expect(
      payFixed(uid, fixed, { amount: 50_000, paymentMethod: fixed.paymentMethod }),
    ).rejects.toThrow(/No se encontró la cuenta/);
    expect(await movementsOf(fixed.id)).toBe(0);
  });
});

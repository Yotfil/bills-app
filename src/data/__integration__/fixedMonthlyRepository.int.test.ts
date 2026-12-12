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
  deleteDoc,
  disableNetwork,
  doc,
  enableNetwork,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { FIRESTORE_EMULATOR_HOST } from '../emulatorPorts';
import { accountsCol, fixedMonthlyCol, transactionsCol } from '../collections';
import { createAccount } from '../accountRepository';
import { create, getById } from '../crud';
import {
  autoPayFixed,
  clearFixedMonthly,
  deleteFixedMonthly,
  linkFixedToTransaction,
  listFixedMonthlyForMonth,
  markFixedApplicable,
  markFixedNotApplicable,
  payFixed,
  revertFixedPayment,
  subscribeUnpaidFixeds,
} from '../fixedMonthlyRepository';
import { createTransaction, deleteTransaction, editTransaction } from '../transactionService';
import { fromDateInputValue, toDateInputValue } from '../../lib/date';
import type { CreateInput } from '../crud';
import type { FixedObligationMonthly } from '../../domain/types';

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

  // Un fijo destinado por una versión vieja de la app (antes de la Etapa 3). Se escribe SIN converter: el
  // dominio ya no admite 'allocated'. Las reglas lo siguen aceptando hasta el PR 10 (T1).
  const rawFixedRef = (id: string) => doc(db!, 'users', uid, 'fixedMonthly', id);
  const markLegacyAllocated = (id: string) =>
    updateDoc(rawFixedRef(id), { status: 'allocated', allocatedAt: serverTimestamp() });
  const rawStatusOf = async (id: string) => (await getDoc(rawFixedRef(id))).data()?.status;
  const rawAllocatedAtOf = async (id: string) =>
    (await getDoc(rawFixedRef(id))).data()?.allocatedAt;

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

  // Etapa 2, PR 7: las reglas de Firestore también lo frenan. Un dispositivo con una copia vieja (que
  // lo ve pendiente) no borra el fijo que otro ya pagó: dejaría el movimiento sin su fijo.
  it('las reglas no dejan borrar un fijo pagado desde una copia vieja', async () => {
    const accId = await createAccount(uid, {
      name: 'Copia vieja',
      type: 'savings',
      initialBalance: 500_000,
    });
    const staleCopy = await seedFixed(accId, 80_000, '2026-10');
    await payFixed(uid, staleCopy, { amount: 80_000, paymentMethod: staleCopy.paymentMethod });

    // `staleCopy` es de antes del pago: el cliente lo deja pasar y el servidor lo rechaza.
    await expect(deleteFixedMonthly(uid, staleCopy)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect((await getById(fixedMonthlyCol(uid), staleCopy.id))?.status).toBe('paid');
  });

  it('un fijo pendiente se borra, y borrar uno que ya no existe no falla', async () => {
    const accId = await createAccount(uid, {
      name: 'Borrar pendiente',
      type: 'savings',
      initialBalance: 500_000,
    });
    const fixed = await seedFixed(accId, 30_000, '2026-10');

    await deleteFixedMonthly(uid, fixed);
    expect(await getById(fixedMonthlyCol(uid), fixed.id)).toBeNull();
    await expect(deleteFixedMonthly(uid, fixed)).resolves.toBeUndefined();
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

  /** Fijo del mes con día de cobro (por defecto el 1: con `todayDay` 28 ya toca pagarlo). */
  const seedAutoFixed = async (accId: string, amount: number, autoPayDay = 1) =>
    create(fixedMonthlyCol(uid), { ...fixedDraft(accId, amount, '2026-07'), autoPayDay });

  /** Opciones del auto-pago: hoy es el 28 y la cuenta del pago es la que está en el servidor. */
  const autoOptions = async (accId: string, todayDay = 28) => ({
    todayDay,
    daysInMonth: 31,
    context: { accounts: [(await getById(accountsCol(uid), accId))!], cards: [], loans: [] },
  });

  it('dos auto-pagos simultáneos del mismo fijo crean un solo movimiento', async () => {
    const accId = await createAccount(uid, {
      name: 'Auto',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const fixedId = await seedAutoFixed(accId, 100_000);
    const options = await autoOptions(accId);

    const results = await Promise.all([
      autoPayFixed(uid, fixedId, options),
      autoPayFixed(uid, fixedId, options),
    ]);

    expect(results.sort()).toEqual(['not_due', 'paid']);
    const paid = await getById(fixedMonthlyCol(uid), fixedId);
    expect(paid?.status).toBe('paid');
    expect(paid?.autoPaidAt).toBeTruthy();
    expect(await movementsOf(fixedId)).toBe(1);
    expect(await balanceOf(accId)).toBe(900_000);
  });

  it('el auto-pago no hace nada si el fijo ya se pagó a mano', async () => {
    const accId = await createAccount(uid, {
      name: 'Auto ya pagado',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const fixedId = await seedAutoFixed(accId, 100_000);
    const fixed = (await getById(fixedMonthlyCol(uid), fixedId))!;
    await payFixed(uid, fixed, { amount: 100_000, paymentMethod: fixed.paymentMethod });

    expect(await autoPayFixed(uid, fixedId, await autoOptions(accId))).toBe('not_due');
    expect(await movementsOf(fixedId)).toBe(1);
    expect(await balanceOf(accId)).toBe(900_000);
  });

  // La decisión se toma con la copia del SERVIDOR: la del dispositivo puede estar vieja.
  it('si en el servidor el día de cobro ya cambió y aún no llega, no lo paga', async () => {
    const accId = await createAccount(uid, {
      name: 'Auto día movido',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    // Otro dispositivo movió el cobro al 25; este cree que hoy (10) ya tocaba.
    const fixedId = await seedAutoFixed(accId, 100_000, 25);

    expect(await autoPayFixed(uid, fixedId, await autoOptions(accId, 10))).toBe('not_due');
    expect(await movementsOf(fixedId)).toBe(0);
    expect(await balanceOf(accId)).toBe(1_000_000);
  });

  // D9: el auto-pago se fecha el día de cobro, no el día en que se abre la app.
  it('el auto-pago queda con la fecha del día de cobro', async () => {
    const accId = await createAccount(uid, {
      name: 'Auto fecha',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const fixedId = await seedAutoFixed(accId, 50_000, 3);

    expect(await autoPayFixed(uid, fixedId, await autoOptions(accId))).toBe('paid');

    const paid = await getById(fixedMonthlyCol(uid), fixedId);
    const txn = await getById(transactionsCol(uid), paid!.transactionId!);
    expect(toDateInputValue(txn!.date)).toBe('2026-07-03');
  });

  // Sin "Destinado" (Etapa 3, T1): un fijo destinado por una versión vieja se lee pendiente, así que el
  // auto-pago lo paga en su día de cobro como a cualquier otro (antes "Destinado" lo dejaba sin pagar).
  it('el auto-pago también paga un fijo destinado por una versión vieja', async () => {
    const accId = await createAccount(uid, {
      name: 'Auto destinado viejo',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const fixedId = await seedAutoFixed(accId, 100_000);
    await markLegacyAllocated(fixedId);

    expect(await autoPayFixed(uid, fixedId, await autoOptions(accId))).toBe('paid');
    expect(await rawStatusOf(fixedId)).toBe('paid');
    expect(await movementsOf(fixedId)).toBe(1);
    expect(await balanceOf(accId)).toBe(900_000);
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
    // El auto-pago relee la cuenta en la transacción: aunque la copia del dispositivo la creyera en
    // pesos, se salta (D9) sin escribir nada.
    const autoFixedId = await seedAutoFixed(usdId, 50_000);
    const staleOptions = await autoOptions(usdId);
    staleOptions.context.accounts = [
      { ...staleOptions.context.accounts[0]!, foreignCurrency: null },
    ];
    expect(await autoPayFixed(uid, autoFixedId, staleOptions)).toBe('payment_method_foreign');
    expect(await movementsOf(autoFixedId)).toBe(0);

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

  // D2 (Etapa 2, PR 5): "Ya lo anoté" enlaza el fijo con un movimiento que el dueño ya anotó a mano.
  const anotarGasto = async (accId: string, amount: number) => {
    const id = await createTransaction(uid, {
      date: fromDateInputValue('2026-07-05'),
      concept: 'Arriendo julio',
      type: 'expense',
      amount,
      categoryId: 'cat-test',
      source: { kind: 'account', id: accId },
      destination: null,
      adjustmentDirection: null,
      tags: [],
      note: null,
      fixedMonthlyId: null,
      periodMonth: null,
    });
    return (await getById(transactionsCol(uid), id))!;
  };

  it('"Ya lo anoté": enlaza el fijo con el movimiento, sin crear otro ni mover saldos', async () => {
    const accId = await createAccount(uid, {
      name: 'Enlace',
      type: 'savings',
      initialBalance: 2_000_000,
    });
    const txn = await anotarGasto(accId, 1_600_000); // 400.000
    const fixed = await seedFixed(accId, 1_650_000);

    await linkFixedToTransaction(uid, fixed, txn);

    const linked = await getById(fixedMonthlyCol(uid), fixed.id);
    expect(linked?.status).toBe('paid');
    expect(linked?.transactionId).toBe(txn.id);
    expect(linked?.paidAmount).toBe(1_600_000);
    expect(linked?.paidByLink).toBe(true);
    expect((await getById(transactionsCol(uid), txn.id))?.fixedMonthlyId).toBe(fixed.id);
    expect(await movementsOf(fixed.id)).toBe(1);
    expect(await balanceOf(accId)).toBe(400_000);
  });

  it('borrar el movimiento enlazado devuelve el fijo a pendiente', async () => {
    const accId = await createAccount(uid, {
      name: 'Enlace borrado',
      type: 'savings',
      initialBalance: 2_000_000,
    });
    const txn = await anotarGasto(accId, 1_600_000);
    const fixed = await seedFixed(accId, 1_650_000);
    await linkFixedToTransaction(uid, fixed, txn);

    await deleteTransaction(uid, txn.id);

    const back = await getById(fixedMonthlyCol(uid), fixed.id);
    expect(back?.status).toBe('pending');
    expect(back?.transactionId).toBeNull();
    expect(back?.paidByLink).toBe(false);
    expect(await balanceOf(accId)).toBe(2_000_000);
  });

  it('deshacer el pago de un fijo enlazado lo desenlaza sin borrar el movimiento del dueño', async () => {
    const accId = await createAccount(uid, {
      name: 'Enlace deshecho',
      type: 'savings',
      initialBalance: 2_000_000,
    });
    const txn = await anotarGasto(accId, 1_600_000);
    const fixed = await seedFixed(accId, 1_650_000);
    await linkFixedToTransaction(uid, fixed, txn);

    await revertFixedPayment(uid, (await getById(fixedMonthlyCol(uid), fixed.id))!);

    const back = await getById(fixedMonthlyCol(uid), fixed.id);
    expect(back?.status).toBe('pending');
    expect(back?.paidByLink).toBe(false);
    const stillThere = await getById(transactionsCol(uid), txn.id);
    expect(stillThere).not.toBeNull();
    expect(stillThere?.fixedMonthlyId).toBeNull();
    expect(await balanceOf(accId)).toBe(400_000);
  });

  it('"Ya lo anoté" sobre un fijo que ya se pagó se rechaza y no pisa su pago', async () => {
    const accId = await createAccount(uid, {
      name: 'Enlace tarde',
      type: 'savings',
      initialBalance: 5_000_000,
    });
    const txn = await anotarGasto(accId, 1_600_000);
    const stale = await seedFixed(accId, 1_650_000); // la copia que tenía el modal abierto
    await payFixed(uid, stale, { amount: 1_650_000, paymentMethod: stale.paymentMethod });
    const paid = await getById(fixedMonthlyCol(uid), stale.id);

    await expect(linkFixedToTransaction(uid, stale, txn)).rejects.toThrow(/ya está pagado/);

    const after = await getById(fixedMonthlyCol(uid), stale.id);
    expect(after?.transactionId).toBe(paid?.transactionId);
    expect(after?.paidByLink).toBe(false);
    expect((await getById(transactionsCol(uid), txn.id))?.fixedMonthlyId).toBeNull();
  });

  it('un movimiento ya enlazado a un fijo no se enlaza a otro', async () => {
    const accId = await createAccount(uid, {
      name: 'Enlace doble',
      type: 'savings',
      initialBalance: 5_000_000,
    });
    const txn = await anotarGasto(accId, 1_600_000); // copia vieja: aún sin enlace
    const first = await seedFixed(accId, 1_650_000);
    const second = await seedFixed(accId, 1_600_000);
    await linkFixedToTransaction(uid, first, txn);

    await expect(linkFixedToTransaction(uid, second, txn)).rejects.toThrow(/ya está enlazado/);

    expect((await getById(fixedMonthlyCol(uid), second.id))?.status).toBe('pending');
    expect((await getById(transactionsCol(uid), txn.id))?.fixedMonthlyId).toBe(first.id);
  });

  it('un gasto que salió de una cuenta en dólares no se enlaza con un fijo', async () => {
    const pesosId = await createAccount(uid, {
      name: 'Pesos enlace',
      type: 'savings',
      initialBalance: 2_000_000,
    });
    const usdId = await createAccount(uid, {
      name: 'Global66 enlace',
      type: 'savings',
      initialBalance: 400_000,
      foreignCurrency: 'USD',
      foreignAmount: 100,
    });
    const txn = await anotarGasto(usdId, 50_000);
    const fixed = await seedFixed(pesosId, 50_000);

    await expect(linkFixedToTransaction(uid, fixed, txn)).rejects.toThrow(/una cuenta en USD/);

    const after = await getById(fixedMonthlyCol(uid), fixed.id);
    expect(after?.status).toBe('pending');
    expect(after?.paymentMethod).toEqual({ kind: 'account', id: pesosId });
  });

  // Etapa 3, D16: el aviso de Mes de los meses pasados lee los fijos sin pagar de cualquier mes.
  it('la suscripción a los sin pagar trae pendientes y destinados viejos de cualquier mes, no los pagados', async () => {
    const accId = await createAccount(uid, {
      name: 'Sin pagar',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const pending = await seedFixed(accId, 10_000, '2026-03');
    const legacy = await seedFixed(accId, 20_000, '2026-04');
    await markLegacyAllocated(legacy.id);
    const toPay = await seedFixed(accId, 30_000, '2026-04');
    await payFixed(uid, toPay, { amount: 30_000, paymentMethod: toPay.paymentMethod });

    const items = await new Promise<FixedObligationMonthly[]>((resolve) => {
      let stop = () => {};
      stop = subscribeUnpaidFixeds(uid, (data) => {
        stop();
        resolve(data);
      });
    });

    const byId = new Map(items.map((f) => [f.id, f]));
    expect(byId.get(pending.id)?.month).toBe('2026-03');
    // El destinado viejo llega como pendiente (lo traduce el converter, T1).
    expect(byId.get(legacy.id)?.status).toBe('pending');
    expect(byId.has(toPay.id)).toBe(false);
  });

  // Sin "Destinado" (Etapa 3, T1): un documento viejo en 'allocated' se lee pendiente y se paga, enlaza o
  // marca "no aplica" como cualquier pendiente.
  it('un fijo destinado por una versión vieja se lee pendiente', async () => {
    const accId = await createAccount(uid, {
      name: 'Destinado viejo',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const fixed = await seedFixed(accId, 230_000, '2026-05');
    await markLegacyAllocated(fixed.id);

    expect(await rawStatusOf(fixed.id)).toBe('allocated');
    expect((await getById(fixedMonthlyCol(uid), fixed.id))?.status).toBe('pending');
    const month = await listFixedMonthlyForMonth(uid, '2026-05');
    expect(month.find((f) => f.id === fixed.id)?.status).toBe('pending');
  });

  // Pagar y enlazar no releen el estado: estos dos prueban que las reglas dejan pasar un documento de
  // 'allocated' a pagado. El converter lo cubren "se lee pendiente" y el auto-pago de un destinado viejo.
  it('las reglas dejan pagar un fijo guardado como destinado: queda pagado y baja el saldo', async () => {
    const accId = await createAccount(uid, {
      name: 'Pago destinado viejo',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const fixed = await seedFixed(accId, 230_000);
    await markLegacyAllocated(fixed.id);
    const legacy = await getById(fixedMonthlyCol(uid), fixed.id);

    await payFixed(uid, legacy!, { amount: 230_000, paymentMethod: legacy!.paymentMethod });

    expect(await rawStatusOf(fixed.id)).toBe('paid');
    expect(await balanceOf(accId)).toBe(770_000);
  });

  it('las reglas dejan enlazar un fijo guardado como destinado: queda pagado', async () => {
    const accId = await createAccount(uid, {
      name: 'Enlace destinado',
      type: 'savings',
      initialBalance: 2_000_000,
    });
    const txn = await anotarGasto(accId, 1_600_000);
    const fixed = await seedFixed(accId, 1_650_000);
    await markLegacyAllocated(fixed.id);

    await linkFixedToTransaction(uid, fixed, txn);

    expect(await rawStatusOf(fixed.id)).toBe('paid');
  });

  it('"Este mes no aplica" sobre un fijo ya pagado no hace nada', async () => {
    const accId = await createAccount(uid, {
      name: 'No aplica tarde',
      type: 'savings',
      initialBalance: 2_000_000,
    });
    const fixed = await seedFixed(accId, 300_000);
    await payFixed(uid, fixed, { amount: 300_000, paymentMethod: fixed.paymentMethod });

    await markFixedNotApplicable(uid, fixed.id);

    const after = await getById(fixedMonthlyCol(uid), fixed.id);
    expect(after?.status).toBe('paid');
    expect(after?.notApplicable).toBe(false);
    expect(after?.transactionId).not.toBeNull();
    expect(await balanceOf(accId)).toBe(1_700_000);
  });

  it('pasar a transferencia el movimiento enlazado devuelve el fijo a pendiente y lo desenlaza', async () => {
    const accId = await createAccount(uid, {
      name: 'Enlace editado',
      type: 'savings',
      initialBalance: 2_000_000,
    });
    const otherId = await createAccount(uid, {
      name: 'Enlace editado destino',
      type: 'savings',
      initialBalance: 0,
    });
    const txn = await anotarGasto(accId, 1_600_000);
    const fixed = await seedFixed(accId, 1_650_000);
    await linkFixedToTransaction(uid, fixed, txn);

    // El dueño corrige: no era el arriendo, era una transferencia entre sus cuentas.
    const { id: _id, createdAt: _c, updatedAt: _u, schemaVersion: _s, ...draft } = txn;
    await editTransaction(uid, txn.id, {
      ...draft,
      type: 'transfer',
      categoryId: null,
      destination: { kind: 'account', id: otherId },
    });

    const back = await getById(fixedMonthlyCol(uid), fixed.id);
    expect(back?.status).toBe('pending');
    expect(back?.transactionId).toBeNull();
    expect(back?.paidByLink).toBe(false);
    const edited = await getById(transactionsCol(uid), txn.id);
    expect(edited?.fixedMonthlyId).toBeNull();
    expect(edited?.periodMonth).toBeNull();
    expect(await balanceOf(otherId)).toBe(1_600_000);
  });

  it('cambiar la cuenta del movimiento que paga un fijo actualiza el medio del fijo', async () => {
    const accId = await createAccount(uid, {
      name: 'Medio viejo',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const otherId = await createAccount(uid, {
      name: 'Medio nuevo',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const fixed = await seedFixed(accId, 230_000);
    await payFixed(uid, fixed, { amount: 230_000, paymentMethod: fixed.paymentMethod });
    const txnId = (await getById(fixedMonthlyCol(uid), fixed.id))!.transactionId!;
    const txn = await getById(transactionsCol(uid), txnId);

    const { id: _id, createdAt: _c, updatedAt: _u, schemaVersion: _s, ...draft } = txn!;
    await editTransaction(uid, txnId, { ...draft, source: { kind: 'account', id: otherId } });

    const edited = await getById(fixedMonthlyCol(uid), fixed.id);
    expect(edited?.status).toBe('paid');
    expect(edited?.transactionId).toBe(txnId);
    expect(edited?.paymentMethod).toEqual({ kind: 'account', id: otherId });
    expect(await balanceOf(accId)).toBe(1_000_000);
    expect(await balanceOf(otherId)).toBe(770_000);
  });

  // D12 (Etapa 2, PR 5): "Este mes no aplica" saca el fijo de pendientes sin tocar saldos.
  it('"Este mes no aplica" sobre un destinado viejo lo deja pendiente y se puede deshacer, sin mover saldos', async () => {
    const accId = await createAccount(uid, {
      name: 'No aplica',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const fixed = await seedFixed(accId, 120_000);
    await markLegacyAllocated(fixed.id);

    await markFixedNotApplicable(uid, fixed.id);
    const skipped = await getById(fixedMonthlyCol(uid), fixed.id);
    expect(skipped?.notApplicable).toBe(true);
    expect(await rawStatusOf(fixed.id)).toBe('pending'); // la base ya no dice 'allocated'
    expect(await rawAllocatedAtOf(fixed.id)).toBeNull(); // ni guarda cuándo se destinó

    await markFixedApplicable(uid, fixed.id);
    expect((await getById(fixedMonthlyCol(uid), fixed.id))?.notApplicable).toBe(false);
    expect(await balanceOf(accId)).toBe(1_000_000);
  });

  it('pagar un fijo marcado "no aplica" apaga la marca (al final sí aplicó)', async () => {
    const accId = await createAccount(uid, {
      name: 'Sí aplicó',
      type: 'savings',
      initialBalance: 1_000_000,
    });
    const fixed = await seedFixed(accId, 120_000);
    await markFixedNotApplicable(uid, fixed.id);

    await payFixed(uid, fixed, { amount: 120_000, paymentMethod: fixed.paymentMethod });

    const paid = await getById(fixedMonthlyCol(uid), fixed.id);
    expect(paid?.status).toBe('paid');
    expect(paid?.notApplicable).toBe(false);
  });

  // Revisión del PR 5: un fijo con auto-pago que se enlaza y luego se desenlaza (o se borra su
  // movimiento) NO debe auto-pagarse otra vez: el movimiento del dueño sigue ahí y el gasto contaría doble.
  it('desenlazar un fijo con auto-pago no lo vuelve a auto-pagar', async () => {
    const accId = await createAccount(uid, {
      name: 'Enlace auto',
      type: 'savings',
      initialBalance: 2_000_000,
    });
    const txn = await anotarGasto(accId, 50_000);
    const fixedId = await seedAutoFixed(accId, 50_000, 1);
    await linkFixedToTransaction(uid, (await getById(fixedMonthlyCol(uid), fixedId))!, txn);

    await revertFixedPayment(uid, (await getById(fixedMonthlyCol(uid), fixedId))!);

    expect(await autoPayFixed(uid, fixedId, await autoOptions(accId))).toBe('not_due');
    expect(await balanceOf(accId)).toBe(1_950_000);
  });

  it('el movimiento enlazado toma el mes del fijo y lo suelta al desenlazar', async () => {
    const accId = await createAccount(uid, {
      name: 'Enlace mes',
      type: 'savings',
      initialBalance: 2_000_000,
    });
    const txn = await anotarGasto(accId, 1_600_000); // 5 de julio
    const fixed = await seedFixed(accId, 1_650_000, '2026-08'); // el arriendo de agosto, pagado en julio

    await linkFixedToTransaction(uid, fixed, txn);
    expect((await getById(transactionsCol(uid), txn.id))?.periodMonth).toBe('2026-08');

    await revertFixedPayment(uid, (await getById(fixedMonthlyCol(uid), fixed.id))!);
    expect((await getById(transactionsCol(uid), txn.id))?.periodMonth).toBeNull();
  });

  it('deshacer un fijo enlazado cuyo movimiento ya no existe lo deja pendiente igual', async () => {
    const accId = await createAccount(uid, {
      name: 'Enlace huérfano',
      type: 'savings',
      initialBalance: 2_000_000,
    });
    const txn = await anotarGasto(accId, 1_600_000);
    const fixed = await seedFixed(accId, 1_650_000);
    await linkFixedToTransaction(uid, fixed, txn);
    // Otro dispositivo borró el movimiento sin que este lo supiera.
    await deleteDoc(doc(transactionsCol(uid), txn.id));

    await revertFixedPayment(uid, (await getById(fixedMonthlyCol(uid), fixed.id))!);

    expect((await getById(fixedMonthlyCol(uid), fixed.id))?.status).toBe('pending');
  });
});

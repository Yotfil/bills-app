// Tests de INTEGRACIÓN de las categorías de sistema contra el Firebase Emulator Suite (Etapa 2, PR 10,
// D6). Validan que "Costos del banco" se crea para un usuario que ya tenía categorías, que pasa las
// reglas y que asegurarla dos veces (o desde dos dispositivos a la vez) no la duplica.
//
// Cómo correr: `npm run test:int` (requiere el emulador YA arriba: `npm run emulators`).
// La suite se SALTA sola si no está en modo emulador o el emulador no responde.
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { deleteDoc, doc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { FIRESTORE_EMULATOR_HOST } from '../emulatorPorts';
import { categoriesCol } from '../collections';
import { listAll } from '../crud';
import { BANK_COSTS_CATEGORY_NAME, ensureSystemCategories } from '../categoryRepository';
import { ensureUserSettings } from '../userRepository';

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

describe.skipIf(!ENABLED)('categorías de sistema (integración con emulador)', () => {
  let uid: string;

  const bankCosts = async () =>
    (await listAll(categoriesCol(uid))).filter(
      (c) => c.isSystem && c.name === BANK_COSTS_CATEGORY_NAME,
    );

  beforeAll(async () => {
    const email = `int-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.com`;
    await allowEmail(email);
    const cred = await createUserWithEmailAndPassword(auth!, email, 'test1234');
    uid = cred.user.uid;
    await ensureUserSettings(uid); // siembra el set base con las dos de sistema
  });

  it('un usuario nuevo ya la trae de la siembra: asegurar no crea otra', async () => {
    expect(await bankCosts()).toHaveLength(1);
    expect(await ensureSystemCategories(uid)).toBe(0);
    expect(await bankCosts()).toHaveLength(1);
  });

  it('a quien ya tenía categorías se la crea una sola vez, aunque se asegure a la vez dos veces', async () => {
    // Un usuario de antes del PR 10: tiene categorías pero no "Costos del banco".
    for (const cat of await bankCosts()) await deleteDoc(doc(categoriesCol(uid), cat.id));
    expect(await bankCosts()).toHaveLength(0);

    const results = await Promise.all([ensureSystemCategories(uid), ensureSystemCategories(uid)]);
    expect(results.reduce((a, b) => a + b, 0)).toBe(1);

    const created = await bankCosts();
    expect(created).toHaveLength(1);
    expect(created[0]!.id).toBe('system-bank-costs');
    expect(created[0]!.includeInSpendReports).toBe(false);
  });
});

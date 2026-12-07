// Tests de INTEGRACIÓN de los ajustes del usuario contra el Firebase Emulator Suite (CLAUDE.md §9.2).
// Validan que el tope POR COMPRA de antojo (§5.8) se guarda en `users/{uid}`, pasa las reglas y se
// quita para volver al de por defecto.
//
// Cómo correr: `npm run test:int` (requiere el emulador YA arriba: `npm run emulators`).
// La suite se SALTA sola si no está en modo emulador o el emulador no responde.
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { FIRESTORE_EMULATOR_HOST } from '../emulatorPorts';
import { ensureUserSettings, setAntojoMaxPerPurchase } from '../userRepository';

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

describe.skipIf(!ENABLED)('tope por compra de antojo (integración con emulador)', () => {
  let uid: string;

  beforeAll(async () => {
    const email = `int-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.com`;
    await allowEmail(email);
    const cred = await createUserWithEmailAndPassword(auth!, email, 'test1234');
    uid = cred.user.uid;
    await ensureUserSettings(uid);
  });

  it('guarda el tope en los ajustes del usuario y lo quita con null', async () => {
    const ref = doc(db!, 'users', uid);

    await setAntojoMaxPerPurchase(uid, 20_000);
    expect((await getDoc(ref)).get('antojoMaxPerPurchase')).toBe(20_000);

    await setAntojoMaxPerPurchase(uid, null);
    const after = await getDoc(ref);
    expect(after.get('antojoMaxPerPurchase')).toBeUndefined();
    // El resto de los ajustes sigue intacto.
    expect(after.get('currency')).toBe('COP');
  });
});

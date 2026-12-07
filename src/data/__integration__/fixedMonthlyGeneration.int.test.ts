// Tests de INTEGRACIÓN de la generación de los fijos del mes contra el Firebase Emulator Suite
// (CLAUDE.md §5.10; Etapa 2, PR 3, causa 3). Dos generaciones del mismo mes a la vez (dos dispositivos,
// o el watcher y "Pagar cuota") no deben duplicar fijos, tampoco en un mes generado con ids aleatorios
// por la versión anterior de la app.
//
// Cómo correr: `npm run test:int` (requiere el emulador YA arriba: `npm run emulators`).
// La suite se SALTA sola si no está en modo emulador o el emulador no responde.
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { auth, db } from '../firebase';
import { FIRESTORE_EMULATOR_HOST } from '../emulatorPorts';
import { fixedMonthlyCol, fixedTemplatesCol } from '../collections';
import { create, listAll } from '../crud';
import {
  addFixedMonthlyFromTemplates,
  generateFixedMonthly,
  listFixedMonthlyForMonth,
} from '../fixedMonthlyRepository';
import { generateMonthlyFixeds } from '../../domain/rollover';
import type { CreateInput } from '../crud';
import type { FixedObligationMonthly, FixedObligationTemplate } from '../../domain/types';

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

describe.skipIf(!ENABLED)('generación de los fijos del mes (integración con emulador)', () => {
  let uid: string;

  beforeAll(async () => {
    const email = `int-gen-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.com`;
    await allowEmail(email);
    const cred = await createUserWithEmailAndPassword(auth!, email, 'test1234');
    uid = cred.user.uid;
    // Dos plantillas activas: Luz y Agua.
    for (const [name, amount] of [
      ['Luz', 230_000],
      ['Agua', 45_000],
    ] as const) {
      const template: CreateInput<FixedObligationTemplate> = {
        name,
        budgetedAmount: amount,
        categoryId: 'cat-servicios',
        defaultPaymentMethod: { kind: 'account', id: 'acc-1' },
        payKind: 'expense',
        debtTargetId: null,
        active: true,
        sortOrder: 0,
        archived: false,
        archivedAt: null,
      };
      await create(fixedTemplatesCol(uid), template);
    }
  });

  const namesOf = async (month: string) =>
    (await listFixedMonthlyForMonth(uid, month)).map((f) => f.name).sort();

  it('dos generaciones del mismo mes a la vez crean cada fijo una sola vez', async () => {
    const month = '2031-01';
    await Promise.all([generateFixedMonthly(uid, month), generateFixedMonthly(uid, month)]);

    expect(await namesOf(month)).toEqual(['Agua', 'Luz']);
    const ids = (await listFixedMonthlyForMonth(uid, month)).map((f) => f.id);
    expect(ids.every((id) => id.startsWith(`${month}_`))).toBe(true);
  });

  it('un mes generado con ids aleatorios (versión anterior) no se duplica', async () => {
    const month = '2031-02';
    // La versión anterior generó solo Luz, con id aleatorio.
    const luzTemplate = (await listAll(fixedTemplatesCol(uid))).find((t) => t.name === 'Luz');
    const [luzDraft] = generateMonthlyFixeds([luzTemplate!], month);
    await create(fixedMonthlyCol(uid), luzDraft as CreateInput<FixedObligationMonthly>);

    const created = await generateFixedMonthly(uid, month);

    expect(created).toBe(1); // solo Agua
    expect(await namesOf(month)).toEqual(['Agua', 'Luz']);
  });

  it('agregar plantillas a un mes ya generado no duplica las que ya están', async () => {
    const month = '2031-03';
    await generateFixedMonthly(uid, month);
    const templates = await listAll(fixedTemplatesCol(uid));

    const added = await addFixedMonthlyFromTemplates(uid, month, templates);

    expect(added).toBe(0);
    expect(await namesOf(month)).toEqual(['Agua', 'Luz']);
  });
});

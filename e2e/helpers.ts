import { expect, type Page } from '@playwright/test';

// Helpers de e2e (CLAUDE.md §12.2). Corren contra el Emulator Suite: cada test crea un
// usuario nuevo con correo único, así que su árbol `users/{uid}` queda aislado del resto
// y los tests pueden correr en paralelo sin pisarse.

/** Correo único por test para no chocar con otros usuarios del emulador. */
export function uniqueEmail(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `e2e-${Date.now()}-${rand}@test.com`;
}

const PASSWORD = 'test1234';

const FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
const EMULATOR_PROJECT = 'demo-bills';

/**
 * Aprueba un correo en la allowlist (early access) saltándose las reglas vía la REST API del
 * emulador de Firestore (`Authorization: Bearer owner` = admin). En producción la lista la
 * administra el dueño desde la consola; en los e2e la sembramos para que el usuario de prueba
 * pase el candado y llegue al onboarding/app en vez de la pantalla "sin acceso".
 */
export async function allowEmail(email: string): Promise<void> {
  const path = `projects/${EMULATOR_PROJECT}/databases/(default)/documents/allowlist/${encodeURIComponent(email)}`;
  const res = await fetch(`http://${FIRESTORE_EMULATOR_HOST}/v1/${path}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: {} }),
  });
  if (!res.ok) throw new Error(`No se pudo sembrar la allowlist (${res.status})`);
}

/**
 * Registra un usuario nuevo por correo/contraseña y espera a aterrizar en el onboarding
 * (todo usuario nuevo arranca con `onboardingCompleted = false`).
 */
export async function registerNewUser(page: Page, email = uniqueEmail()): Promise<string> {
  // Aprueba el correo ANTES de registrarse, para que el chequeo de allowlist (al autenticarse)
  // lo deje pasar al onboarding en vez de la pantalla "sin acceso".
  await allowEmail(email);
  await page.goto('/');
  await page.getByRole('button', { name: 'Regístrate' }).click();
  await page.getByPlaceholder('Correo').fill(email);
  await page.getByPlaceholder('Contraseña').fill(PASSWORD);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  // Aterriza en el onboarding.
  await expect(page.getByRole('button', { name: 'Empecemos' })).toBeVisible();
  return email;
}

/**
 * Atajo para los tests que necesitan la app ya usable: registra un usuario, siembra UNA
 * cuenta con su saldo en el onboarding y entra a la app, que abre en Anotar (saltando el resto
 * de pasos).
 */
export async function signUpWithAccount(
  page: Page,
  account: { name: string; balance: number },
): Promise<void> {
  await registerNewUser(page);
  await page.getByRole('button', { name: 'Empecemos' }).click();
  await page.getByRole('button', { name: '+ Agregar cuenta' }).click();
  await page.getByPlaceholder('Nombre (p.ej. Bancolombia)').fill(account.name);
  await page.getByPlaceholder('Saldo inicial (COP)').fill(String(account.balance));
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  // La cuenta aparece en la lista del onboarding.
  await expect(page.getByText(account.name)).toBeVisible();
  // Salir del onboarding entra a la app (pantalla Anotar, §16.1) y marca onboardingCompleted.
  await page.getByRole('button', { name: 'Saltar por ahora' }).click();
  await expect(page.getByRole('heading', { name: 'Anotar' })).toBeVisible();
}

/** Regex para encontrar un monto COP por su agrupación de miles (evita el NBSP del símbolo). */
export function copDigits(amount: number): RegExp {
  const grouped = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(amount);
  // Escapa los puntos para usarlo como patrón literal.
  return new RegExp(grouped.replace(/\./g, '\\.'));
}

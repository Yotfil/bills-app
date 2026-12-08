// Puertos que usan los e2e. Por defecto: Firestore 8080 y Auth 9099 (los de `firebase.json`) y el
// servidor de pruebas de Vite en 5174. Si alguno está ocupado en la máquina, se cambia con una
// variable de entorno sin tocar código (las dos primeras son las mismas que lee la app, ver
// `src/data/emulatorPorts.ts`):
//
//   VITE_FIRESTORE_EMULATOR_PORT=8085 VITE_AUTH_EMULATOR_PORT=9098 E2E_PORT=5175 npm run e2e
const port = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

export const FIRESTORE_EMULATOR_PORT = port(process.env.VITE_FIRESTORE_EMULATOR_PORT, 8080);
export const AUTH_EMULATOR_PORT = port(process.env.VITE_AUTH_EMULATOR_PORT, 9099);
export const E2E_PORT = port(process.env.E2E_PORT, 5174);

export const FIRESTORE_EMULATOR_URL = `http://127.0.0.1:${FIRESTORE_EMULATOR_PORT}`;
export const AUTH_EMULATOR_URL = `http://127.0.0.1:${AUTH_EMULATOR_PORT}`;
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;

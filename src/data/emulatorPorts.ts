// Puertos del Firebase Emulator Suite (solo desarrollo y pruebas). Por defecto los de
// `firebase.json`: Firestore 8080 y Auth 9099. Si alguno está ocupado en la máquina (el 8080 es muy
// común), se cambia con una variable de entorno SIN tocar código: la misma variable la leen
// `npm run emulators`, la app en modo emulador, los tests de integración y los e2e.
//
//   VITE_FIRESTORE_EMULATOR_PORT=8085 VITE_AUTH_EMULATOR_PORT=9098 npm run emulators
//   VITE_FIRESTORE_EMULATOR_PORT=8085 VITE_AUTH_EMULATOR_PORT=9098 npm run test:int
const port = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

export const FIRESTORE_EMULATOR_PORT = port(import.meta.env.VITE_FIRESTORE_EMULATOR_PORT, 8080);
export const AUTH_EMULATOR_PORT = port(import.meta.env.VITE_AUTH_EMULATOR_PORT, 9099);
export const FIRESTORE_EMULATOR_HOST = `127.0.0.1:${FIRESTORE_EMULATOR_PORT}`;

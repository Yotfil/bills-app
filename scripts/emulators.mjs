// Arranca el Firebase Emulator Suite (Auth + Firestore) para desarrollo y pruebas.
//
// Los puertos salen de `firebase.json` (Firestore 8080, Auth 9099). Si alguno está ocupado en la
// máquina, se cambia con una variable de entorno, sin tocar `firebase.json`:
//
//   VITE_FIRESTORE_EMULATOR_PORT=8085 VITE_AUTH_EMULATOR_PORT=9098 npm run emulators
//
// Con otros puertos se escribe una copia de la configuración (`firebase.emulators.local.json`, que
// no se versiona) junto a `firebase.json`, para que las rutas de las reglas sigan valiendo.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const DEFAULT_CONFIG = 'firebase.json';
const LOCAL_CONFIG = 'firebase.emulators.local.json';

function portFromEnv(name) {
  const parsed = Number(process.env[name]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

const firestorePort = portFromEnv('VITE_FIRESTORE_EMULATOR_PORT');
const authPort = portFromEnv('VITE_AUTH_EMULATOR_PORT');

let configFile = DEFAULT_CONFIG;
if (firestorePort || authPort) {
  const config = JSON.parse(readFileSync(DEFAULT_CONFIG, 'utf8'));
  if (firestorePort) config.emulators.firestore.port = firestorePort;
  if (authPort) config.emulators.auth.port = authPort;
  writeFileSync(LOCAL_CONFIG, `${JSON.stringify(config, null, 2)}\n`);
  configFile = LOCAL_CONFIG;
  console.log(
    `Emulador en otros puertos: Firestore ${config.emulators.firestore.port}, Auth ${config.emulators.auth.port}`,
  );
}

// El emulador de Firestore necesita Java; en macOS con Homebrew no siempre está en el PATH.
const env = { ...process.env, PATH: `/opt/homebrew/opt/openjdk/bin:${process.env.PATH}` };
const args = [
  'emulators:start',
  '--only',
  'auth,firestore',
  '--project',
  'demo-bills',
  '--config',
  configFile,
];
const child = spawn('firebase', args, { stdio: 'inherit', env });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code) => process.exit(code ?? 0));

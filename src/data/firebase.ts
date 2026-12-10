// Punto único de inicialización de Firebase (capa de datos, CLAUDE.md §13.3).
// La configuración llega por variables de entorno (ver .env.example); NO se hardcodea.
// Auth (Google + correo/contraseña) y Firestore con persistencia offline se conectan aquí.
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { AUTH_EMULATOR_PORT, FIRESTORE_EMULATOR_PORT } from './emulatorPorts';
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

// Modo emulador (solo para los e2e, CLAUDE.md §12.2): cuando `VITE_USE_EMULATOR` está
// activo, la app habla con el Emulator Suite local en vez del Firebase real. Usamos un
// proyecto `demo-*` (convención del emulador: no exige credenciales reales) para que
// `isFirebaseConfigured` sea verdadero sin filtrar claves de producción.
const useEmulator = import.meta.env.VITE_USE_EMULATOR === '1';

const firebaseConfig = useEmulator
  ? { apiKey: 'demo-key', projectId: 'demo-bills', authDomain: 'localhost' }
  : {
      apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: import.meta.env.VITE_FIREBASE_APP_ID,
    };

// Si faltan las claves (p.ej. dev/CI sin `.env.local`), NO inicializamos Firebase: así la
// app sigue renderizando (se ve el login) en vez de tumbarse con `auth/invalid-api-key`.
// Las acciones de auth/datos avisan con un mensaje claro hasta que se configuren las claves.
export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

export const app: FirebaseApp | null = isFirebaseConfigured ? initializeApp(firebaseConfig) : null;

export const auth: Auth | null = app ? getAuth(app) : null;

// Persistencia offline obligatoria (CLAUDE.md §3): la app debe funcionar sin señal
// y sincronizar al reconectar.
//
// Long polling forzado: en Safari/iPhone (WebKit) el canal en streaming de Firestore se puede trabar.
// La conexión sigue abierta, pero los datos no llegan a la app ni sube lo anotado, hasta cerrarla y
// abrirla. En el iPhone pasaba tras "Recalcular saldos" y "Descargar registro", que abren consultas
// nuevas; en WebKit con el emulador, al arrancar (5 de 7 veces). La auto-detección (activa por defecto)
// no lo rescata una vez abierto el canal. Con long polling no se reprodujo (0 de 16); cuesta algo más de
// tráfico y latencia, que en esta app no se nota.
export const db: Firestore | null = app
  ? initializeFirestore(app, {
      experimentalForceLongPolling: true,
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    })
  : null;

// En modo emulador, reapuntamos Auth y Firestore a los puertos locales del Emulator Suite.
if (useEmulator && auth && db) {
  connectAuthEmulator(auth, `http://127.0.0.1:${AUTH_EMULATOR_PORT}`, { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', FIRESTORE_EMULATOR_PORT);
}

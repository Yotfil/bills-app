import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuthSync } from './ui/hooks/useAuthSync';
import { useStorageHangWatch } from './ui/hooks/useStorageHangWatch';
import { useUserSettings } from './ui/hooks/useUserSettings';
import { useSessionStore } from './store/sessionStore';
import { LoginScreen } from './ui/screens/LoginScreen';
import { NoAccessScreen } from './ui/screens/NoAccessScreen';
import { OnboardingScreen } from './ui/screens/onboarding/OnboardingScreen';
import { Splash } from './ui/components/Splash';
import { AppLayout } from './ui/AppLayout';
// Hot-path (barra inferior + captura): se cargan eager para que la navegación principal sea instantánea.
import { MoreScreen } from './ui/screens/MoreScreen';
import { AddTransactionScreen } from './ui/screens/AddTransactionScreen';
import { RegistroScreen } from './ui/screens/RegistroScreen';
import { AnotarScreen } from './ui/screens/anotar/AnotarScreen';
import { DashboardScreen } from './ui/screens/dashboard/DashboardScreen';
import { MesScreen } from './ui/screens/mes/MesScreen';
import { MesFijosView } from './ui/screens/mes/MesFijosView';
import { MesPresupuestosView } from './ui/screens/mes/MesPresupuestosView';
// Pantallas secundarias (deep links de "Más"): lazy → fuera del chunk inicial (§13.3). Son named
// exports, así que el dynamic import mapea a `default` para `React.lazy`.
const SettingsScreen = lazy(() =>
  import('./ui/screens/SettingsScreen').then((m) => ({ default: m.SettingsScreen })),
);
const AccountsScreen = lazy(() =>
  import('./ui/screens/AccountsScreen').then((m) => ({ default: m.AccountsScreen })),
);
const CardsScreen = lazy(() =>
  import('./ui/screens/CardsScreen').then((m) => ({ default: m.CardsScreen })),
);
const EntityMovementsScreen = lazy(() =>
  import('./ui/screens/EntityMovementsScreen').then((m) => ({
    default: m.EntityMovementsScreen,
  })),
);
const PlantillaScreen = lazy(() =>
  import('./ui/screens/plantilla/PlantillaScreen').then((m) => ({ default: m.PlantillaScreen })),
);
const BudgetHistoryScreen = lazy(() =>
  import('./ui/screens/budgets/BudgetHistoryScreen').then((m) => ({
    default: m.BudgetHistoryScreen,
  })),
);
const LoansScreen = lazy(() =>
  import('./ui/screens/loans/LoansScreen').then((m) => ({ default: m.LoansScreen })),
);
const CategoriesScreen = lazy(() =>
  import('./ui/screens/categories/CategoriesScreen').then((m) => ({ default: m.CategoriesScreen })),
);
const ArchivedScreen = lazy(() =>
  import('./ui/screens/archived/ArchivedScreen').then((m) => ({ default: m.ArchivedScreen })),
);
const ReportsScreen = lazy(() =>
  import('./ui/screens/reports/ReportsScreen').then((m) => ({ default: m.ReportsScreen })),
);
const SubscriptionsScreen = lazy(() =>
  import('./ui/screens/subscriptions/SubscriptionsScreen').then((m) => ({
    default: m.SubscriptionsScreen,
  })),
);

// Raíz: decide qué mostrar según el estado de la sesión (CLAUDE.md §3).
//   loading         → splash mientras Firebase resuelve si hay sesión
//   unauthenticated → pantalla de login
//   authenticated   → la app (router + barra inferior)
function App() {
  // Primero: si el almacenamiento local del dispositivo se cuelga (iPhone), ni la sesión resuelve.
  useStorageHangWatch();
  useAuthSync();
  const status = useSessionStore((s) => s.status);
  const access = useSessionStore((s) => s.access);
  const { settings, loading: settingsLoading } = useUserSettings();

  if (status === 'loading') return <Splash />;

  // Sin sesión: el login dentro del Router; cualquier ruta privada cae en "/" (no se queda
  // "colgada" en la barra de direcciones tras cerrar sesión).
  if (status !== 'authenticated') {
    return (
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LoginScreen />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    );
  }

  // Autenticado pero aún verificando la allowlist (early access): spinner hasta resolver.
  if (access === 'checking' || access === 'unknown') return <Splash />;

  // Autenticado pero sin acceso aprobado: pantalla de "acceso por invitación" (la cuenta
  // existe en Auth, pero las reglas le niegan todo dato hasta que el dueño habilite su correo).
  if (access === 'denied') return <NoAccessScreen />;

  // Aprobado: esperamos el doc de ajustes. El onboarding NO atrapa: se puede saltar (queda
  // marcado como completado) y volver luego a `/onboarding` desde el dashboard (§7).
  if (settingsLoading || !settings) return <Splash />;

  return (
    <BrowserRouter>
      {/* Suspense para las pantallas lazy: muestra el splash mientras llega su chunk. */}
      <Suspense fallback={<Splash />}>
        {settings.onboardingCompleted ? (
          <Routes>
            <Route path="/onboarding" element={<OnboardingScreen />} />
            <Route element={<AppLayout />}>
              {/* La app abre en Anotar (§16.1); el dashboard queda en Resumen hasta la Etapa 3. */}
              <Route path="/" element={<AnotarScreen />} />
              <Route path="/resumen" element={<DashboardScreen />} />
              <Route path="/registro" element={<RegistroScreen />} />
              {/* Formulario completo: "Más opciones" de Anotar (divisa, nota, otra fecha…). */}
              <Route path="/agregar" element={<AddTransactionScreen />} />
              {/* Mes (Etapa 3): cada vista en su ruta (T3), con el mes compartido en `MesScreen`. */}
              <Route path="/mes" element={<MesScreen />}>
                <Route index element={<MesFijosView />} />
                <Route path="presupuestos" element={<MesPresupuestosView />} />
              </Route>
              {/* La pantalla Fijos pasó a ser Mes: un enlace guardado no se rompe. */}
              <Route path="/fijos" element={<Navigate to="/mes" replace />} />
              <Route path="/mas" element={<MoreScreen />} />
              <Route path="/mas/cuentas" element={<AccountsScreen />} />
              <Route path="/mas/ahorros" element={<AccountsScreen savingsBucket />} />
              <Route
                path="/mas/cuentas/:id/movimientos"
                element={<EntityMovementsScreen kind="account" />}
              />
              <Route path="/mas/tarjetas" element={<CardsScreen />} />
              <Route
                path="/mas/tarjetas/:id/movimientos"
                element={<EntityMovementsScreen kind="card" />}
              />
              <Route path="/mas/fijos" element={<PlantillaScreen />} />
              {/* Ruta vieja: la plantilla de presupuestos ahora es un tab de Plantilla. */}
              <Route
                path="/mas/presupuestos"
                element={<Navigate to="/mas/fijos?tab=presupuestos" replace />}
              />
              <Route path="/mas/presupuestos/historico" element={<BudgetHistoryScreen />} />
              <Route path="/mas/creditos" element={<LoansScreen />} />
              <Route path="/mas/categorias" element={<CategoriesScreen />} />
              <Route path="/mas/reportes" element={<ReportsScreen />} />
              <Route path="/mas/suscripciones" element={<SubscriptionsScreen />} />
              <Route path="/mas/archivados" element={<ArchivedScreen />} />
              <Route path="/mas/ajustes" element={<SettingsScreen />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        ) : (
          // Aún sin onboarding: cualquier ruta muestra el onboarding (sin redirecciones que atrapen).
          <Routes>
            <Route path="*" element={<OnboardingScreen />} />
          </Routes>
        )}
      </Suspense>
    </BrowserRouter>
  );
}

export default App;

import { useUserCollection } from './useUserCollection';
import { useFixedMonthly } from './useFixedMonthly';
import { useTodayKey } from './useTodayKey';
import { subscribeAccounts } from '../../data/accountRepository';
import { subscribeFixedTemplates } from '../../data/fixedTemplateRepository';
import { computeDisponible, missingMonthFixeds } from '../../domain/disponible';
import type { Account, FixedObligationTemplate } from '../../domain/types';
import type { DisponibleRealState } from './DisponibleRealState';

export type { DisponibleRealState } from './DisponibleRealState';

/**
 * El disponible real de HOY (número-héroe, §4) sin "Destinado" (Etapa 3, D16, D17 y D31): las cuentas de
 * uso en pesos menos los fijos del mes en curso sin pagar que salen de ellas. Es un número de hoy, no del
 * mes que se mire en pantalla: el mes es siempre el actual, y cambia solo al cambiar el día (la PWA puede
 * quedar abierta de un mes al otro).
 */
export function useDisponibleReal(): DisponibleRealState {
  const month = useTodayKey().slice(0, 7);
  const { items: accounts, loading: accountsLoading } =
    useUserCollection<Account>(subscribeAccounts);
  const { items: monthFixeds, loading: fixedsLoading } = useFixedMonthly(month);
  const { items: templates, loading: templatesLoading } =
    useUserCollection<FixedObligationTemplate>(subscribeFixedTemplates);

  // Al cambiar de mes con la app abierta, `useFixedMonthly` entrega un render con los fijos del mes
  // anterior antes de marcar que carga: esos no son los de este mes, así que aún se está cargando.
  const fixedsReady = !fixedsLoading && monthFixeds.every((f) => f.month === month);
  const loading = accountsLoading || templatesLoading || !fixedsReady;
  const summary = computeDisponible({ accounts, monthFixeds, month });
  // Mientras algo carga no se sabe si faltan los fijos: no se avisa antes de tiempo.
  const missing = !loading && missingMonthFixeds(summary, templates);
  return { summary, missingFixedsMonth: missing ? month : null, loading };
}

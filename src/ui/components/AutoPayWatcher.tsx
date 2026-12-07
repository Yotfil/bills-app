import { useEffect, useRef } from 'react';
import { useUserCollection } from '../hooks/useUserCollection';
import { useFixedMonthly } from '../hooks/useFixedMonthly';
import { useNetworkRetry } from '../hooks/useNetworkRetry';
import { useSessionStore } from '../../store/sessionStore';
import { useToastStore } from '../../store/toastStore';
import { subscribeAccounts } from '../../data/accountRepository';
import { subscribeCards } from '../../data/cardRepository';
import { subscribeLoans } from '../../data/loanRepository';
import { autoPayDueFixeds } from '../../data/autoPayService';
import { autoPaySkipMessage, isAutoPayDue } from '../../domain/autoPay';
import { currentMonthKey } from '../../lib/date';
import type { Account, CreditCard, Loan } from '../../domain/types';
import { track } from '../../data/usageTracker';

// Auto-registro de gastos fijos en su día de cobro (CLAUDE.md §5.3). Sin servidor: corre al ABRIR la
// app. Al cargar el mes en curso, registra los fijos cuyo día ya llegó (`isAutoPayDue`). Idempotente:
// cada pago es una transacción que relee el fijo (otro dispositivo no lo paga dos veces) y el guard
// `autoPaidAt` evita repetir tras "Deshacer pago"; el `attempted` ref evita disparar dos veces mientras
// la suscripción refleja el pago. Se monta una vez en el layout.
export function AutoPayWatcher() {
  const uid = useSessionStore((s) => s.user?.uid);
  const month = currentMonthKey();
  const { items: fijos, loading } = useFixedMonthly(month);
  const { items: accounts, loading: accountsLoading } =
    useUserCollection<Account>(subscribeAccounts);
  const { items: cards, loading: cardsLoading } = useUserCollection<CreditCard>(subscribeCards);
  const { items: loans, loading: loansLoading } = useUserCollection<Loan>(subscribeLoans);
  const showToast = useToastStore((s) => s.show);
  const attempted = useRef<Set<string>>(new Set());
  // Los que fallaron al escribir (p.ej. sin señal) se reintentan SOLO al volver la conexión: si se
  // reintentaran con cada cambio de datos, un fallo que se repite dispararía en bucle.
  const failed = useRef<Set<string>>(new Set());
  const { retryKey, startAttempt } = useNetworkRetry();

  // Va antes del efecto principal (React corre los efectos en orden): cuando toca reintentar, primero
  // suelta los fallidos y luego el efecto principal los vuelve a intentar.
  useEffect(() => {
    failed.current.forEach((id) => attempted.current.delete(id));
    failed.current.clear();
  }, [retryKey]);

  useEffect(() => {
    if (!uid || loading || accountsLoading || cardsLoading || loansLoading) return;
    const now = new Date();
    const todayDay = now.getDate();
    // Último día del mes en curso (para disparar días 29–31 en meses cortos).
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const due = fijos.filter(
      (f) => isAutoPayDue(f, todayDay, daysInMonth) && !attempted.current.has(f.id),
    );
    if (due.length === 0) return;
    due.forEach((f) => attempted.current.add(f.id));
    const onFailure = startAttempt();
    const markFailed = (ids: string[]) => {
      ids.forEach((id) => failed.current.add(id));
      onFailure(); // si la señal volvió mientras corría este intento, reintenta ya
    };
    // Registro de uso: solo conteos (deja rastro de cada auto-pago, de los que fallaron y de los que se
    // saltaron). El aviso en pantalla sí nombra los fijos saltados, para pagarlos a mano (D9).
    void autoPayDueFixeds(uid, due, todayDay, { accounts, cards, loans }, daysInMonth)
      .then(({ paid, failedIds, skipped }) => {
        if (paid > 0) track('auto_pay', { count: paid });
        if (failedIds.length > 0) {
          track('auto_pay_error', { count: failedIds.length });
          markFailed(failedIds);
        }
        if (skipped.length > 0) {
          track('auto_pay_skipped', { count: skipped.length });
          // No pisa un aviso que ya está en pantalla (p.ej. el "Deshacer" de lo recién anotado): el
          // fijo sigue pendiente y el aviso vuelve a salir en la próxima apertura.
          if (!useToastStore.getState().toast) showToast(autoPaySkipMessage(skipped));
        }
      })
      .catch(() => {
        track('auto_pay_error', { count: due.length });
        markFailed(due.map((f) => f.id));
      });
  }, [
    uid,
    loading,
    accountsLoading,
    cardsLoading,
    loansLoading,
    fijos,
    accounts,
    cards,
    loans,
    retryKey,
    startAttempt,
    showToast,
  ]);

  return null;
}

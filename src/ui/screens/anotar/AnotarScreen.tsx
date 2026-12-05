import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSessionStore } from '../../../store/sessionStore';
import { useEntryReminderStore } from '../../../store/entryReminderStore';
import { track } from '../../../data/usageTracker';
import { useQueuedTransactionSave } from '../../hooks/useQueuedTransactionSave';
import { useAntojoCap } from '../../hooks/useAntojoCap';
import { QuickEntryForm } from './QuickEntryForm';
import { SpendingLeftCard } from './SpendingLeftCard';
import { MissedEntryBanner } from './MissedEntryBanner';
import { RecentEntries } from './RecentEntries';
import { EditTransactionModal } from '../EditTransactionModal';
import { useAnotarData } from './useAnotarData';
import type { Transaction, TransactionDraft } from '../../../domain/types';
import type { QuickEntryFormHandle } from './QuickEntryFormHandle';

// Pantalla inicial (CLAUDE.md §16.1): la app abre en Anotar. Arriba, el aviso si ayer no se anotó
// nada y cuánto queda para gastar este mes; en el centro, el formulario corto; abajo, lo último que
// se anotó (se corrige sin salir de aquí). Guardar no navega: el aviso confirma con "Deshacer" y el
// formulario queda listo para el siguiente.
export function AnotarScreen() {
  const uid = useSessionStore((s) => s.user?.uid);
  const navigate = useNavigate();
  const { saveNew } = useQueuedTransactionSave();
  const data = useAnotarData();
  const { cap: antojoCap } = useAntojoCap(); // tope por compra que el dueño ajusta en Ajustes
  const [editing, setEditing] = useState<Transaction | null>(null);
  const formRef = useRef<QuickEntryFormHandle>(null);

  // Aviso "Ayer no anotaste nada": se oculta al tocarlo (el dueño ya está anotando lo de ese día) o al
  // decir "No gasté nada" (no vuelve por ese día). Se compara contra el día para que, si la app sigue
  // abierta, otro día sin anotar vuelva a avisar.
  const dismissedDay = useEntryReminderStore((s) => s.dismissedDay);
  const dismissReminder = useEntryReminderStore((s) => s.dismiss);
  const [catchUpDay, setCatchUpDay] = useState<string | null>(null);
  const missedDay = data.missedDay;
  const showReminder = missedDay !== null && missedDay !== dismissedDay && missedDay !== catchUpDay;
  // Registro de uso: cuántas veces se vio el aviso, para saber si sirve (los toques van por data-track).
  useEffect(() => {
    if (showReminder) track('reminder_show');
  }, [showReminder]);

  function catchUp() {
    setCatchUpDay(missedDay);
    formRef.current?.startCatchUp();
  }

  function dismissMissedDay() {
    if (missedDay) dismissReminder(missedDay);
  }

  async function save(draft: TransactionDraft, label: string) {
    if (!uid) throw new Error('Sin sesión');
    await saveNew(uid, draft, label, 'anotar');
  }

  return (
    <div className="flex flex-col gap-4 p-4 pb-24">
      <h1 className="text-xl font-bold text-slate-800">Anotar</h1>
      {data.noAccounts && (
        <Link
          to="/onboarding"
          data-track="anotar_configurar"
          className="rounded-2xl border border-dashed border-slate-300 bg-white p-3 text-center text-sm text-slate-600"
        >
          Aún no tienes cuentas en pesos. ⚙️ Configúralas para empezar a anotar
        </Link>
      )}
      {showReminder && <MissedEntryBanner onCatchUp={catchUp} onDismiss={dismissMissedDay} />}
      {data.spending && <SpendingLeftCard spending={data.spending} />}
      <QuickEntryForm
        ref={formRef}
        categories={data.categories}
        lists={data.lists}
        memory={data.memory}
        frequents={data.frequents}
        antojoCap={antojoCap}
        onSave={save}
        onMoreOptions={(prefill) => navigate('/agregar', { state: { prefill } })}
      />
      <RecentEntries
        transactions={data.latest}
        categories={data.allCategories}
        nameOf={data.nameOf}
        onSelect={setEditing}
      />
      <EditTransactionModal transaction={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

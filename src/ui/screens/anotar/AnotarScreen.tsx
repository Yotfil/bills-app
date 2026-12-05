import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSessionStore } from '../../../store/sessionStore';
import { useQueuedTransactionSave } from '../../hooks/useQueuedTransactionSave';
import { DEFAULT_ANTOJO_MAX } from '../../../domain/antojo';
import { QuickEntryForm } from './QuickEntryForm';
import { SpendingLeftCard } from './SpendingLeftCard';
import { RecentEntries } from './RecentEntries';
import { EditTransactionModal } from '../EditTransactionModal';
import { useAnotarData } from './useAnotarData';
import type { Transaction, TransactionDraft } from '../../../domain/types';

// Pantalla inicial (CLAUDE.md §16.1): la app abre en Anotar. Arriba, cuánto queda para gastar este
// mes; en el centro, el formulario corto; abajo, lo último que se anotó (se corrige sin salir de
// aquí). Guardar no navega: el aviso confirma con "Deshacer" y el formulario queda listo para el
// siguiente.
export function AnotarScreen() {
  const uid = useSessionStore((s) => s.user?.uid);
  const navigate = useNavigate();
  const { saveNew } = useQueuedTransactionSave();
  const data = useAnotarData();
  const [editing, setEditing] = useState<Transaction | null>(null);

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
      {data.spending && <SpendingLeftCard spending={data.spending} />}
      <QuickEntryForm
        categories={data.categories}
        lists={data.lists}
        memory={data.memory}
        frequents={data.frequents}
        antojoCap={DEFAULT_ANTOJO_MAX}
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

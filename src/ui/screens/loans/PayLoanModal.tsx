import { useState, type FormEvent } from 'react';
import { Modal } from '../../components/Modal';
import { SelectField } from '../../components/SelectField';
import { MoneyInput } from '../../components/MoneyInput';
import { LoanCostField } from '../../components/LoanCostField';
import { useSessionStore } from '../../../store/sessionStore';
import { useAsyncAction } from '../../hooks/useAsyncAction';
import { formatCop } from '../../../lib/currency';
import { refToValue, valueToRef } from '../../../lib/entityRef';
import { nowTimestamp } from '../../../lib/date';
import { buildManualTransactionDraft } from '../../../domain/transactionDraft';
import { pesoAccounts } from '../../../domain/accountCurrency';
import { suggestedFinanceCost } from '../../../domain/loanCost';
import { validateTransaction, validationErrorMessage } from '../../../domain/validation';
import { createTransaction } from '../../../data/transactionService';
import type { PayLoanModalProps } from './PayLoanModalProps';

// Pagar una cuota / abonar a un crédito (CLAUDE.md §5.6): es un debt_payment que baja la
// cuenta origen y baja el saldo del crédito (no cuenta como gasto, §5.4). Los intereses y el seguro
// de la cuota (Etapa 2, PR 9, D1) salen de la cuenta pero no bajan el saldo: el crédito baja el capital.
export function PayLoanModal({ open, loan, accounts, onClose }: PayLoanModalProps) {
  if (!loan) return null;
  return (
    <Modal open={open} title={`Abonar a: ${loan.name}`} onClose={onClose}>
      <PayLoanForm key={loan.id} loan={loan} accounts={accounts} onClose={onClose} />
    </Modal>
  );
}

function PayLoanForm({
  loan,
  accounts,
  onClose,
}: {
  loan: NonNullable<PayLoanModalProps['loan']>;
  accounts: PayLoanModalProps['accounts'];
  onClose: () => void;
}) {
  const uid = useSessionStore((s) => s.user?.uid);
  const [amount, setAmount] = useState(String(loan.monthlyPayment));
  const [source, setSource] = useState('');
  // Intereses y seguro (D1): siguen al cálculo (saldo × tasa / 12 + seguro, sin pasar del abono)
  // hasta que el dueño los toca; desde ahí manda lo que escribió (el extracto).
  const [typedCost, setTypedCost] = useState<string | null>(null);
  const paymentAmount = Math.round(Number(amount) || 0);
  const suggestedCost = suggestedFinanceCost(loan, paymentAmount);
  const costText = typedCost ?? (suggestedCost > 0 ? String(suggestedCost) : '');
  // Guarda contra el doble toque y error visible (antes un fallo se perdía en silencio).
  const { busy, error, run } = useAsyncAction();

  // El crédito es en pesos: solo se abona desde cuentas en pesos (§5.1). Desde una cuenta en dólares
  // el abono quedaba en pesos sobre esa cuenta y su saldo visible (en dólares) no bajaba.
  const copAccounts = pesoAccounts(accounts);
  const hidesForeign = copAccounts.length < accounts.length;
  const options = copAccounts.map((a) => ({
    value: refToValue({ kind: 'account', id: a.id }),
    label: a.name,
  }));

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const sourceRef = valueToRef(source);
    if (!uid || !sourceRef) return;
    const ok = await run(async () => {
      const built = buildManualTransactionDraft({
        type: 'debt_payment',
        amount: paymentAmount,
        date: nowTimestamp(),
        concept: `Abono ${loan.name}`,
        categoryId: null,
        source: sourceRef,
        destination: { kind: 'loan', id: loan.id },
      });
      const financeCost = Math.round(Number(costText) || 0);
      const draft = financeCost > 0 ? { ...built, financeCost } : built;
      // Mensaje claro (p.ej. intereses mayores que el abono) antes de que el servicio lo rechace.
      const [firstError] = validateTransaction(draft);
      if (firstError) throw new Error(validationErrorMessage(firstError));
      await createTransaction(uid, draft);
    });
    if (ok) onClose();
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1">
        <span className="text-xs text-slate-400">Monto del abono (COP)</span>
        <MoneyInput
          autoFocus
          value={amount}
          onChange={setAmount}
          className="rounded-xl border border-slate-300 px-4 py-3 text-lg font-semibold outline-none focus:border-slate-500"
        />
        <span className="text-xs text-slate-400">Cuota: {formatCop(loan.monthlyPayment)}</span>
      </label>
      <LoanCostField value={costText} onChange={setTypedCost} amount={paymentAmount} />
      <SelectField
        label="Abonar desde"
        value={source}
        onChange={setSource}
        options={options}
        placeholder="Selecciona cuenta…"
      />
      {hidesForeign && (
        <p className="-mt-2 text-xs text-slate-400">
          Las cuentas en otra moneda no aparecen: las deudas se pagan en pesos (el cambio de moneda
          es manual por ahora).
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="rounded-xl bg-slate-800 py-3 font-medium text-white disabled:opacity-50"
      >
        Confirmar abono
      </button>
    </form>
  );
}

import { useState, type FormEvent } from 'react';
import { Modal } from '../../components/Modal';
import { SelectField } from '../../components/SelectField';
import { MoneyInput } from '../../components/MoneyInput';
import { LoanCostField } from '../../components/LoanCostField';
import { useAsyncAction } from '../../hooks/useAsyncAction';
import { formatCop } from '../../../lib/currency';
import { refToValue, valueToRef } from '../../../lib/entityRef';
import { suggestedFinanceCost } from '../../../domain/loanCost';
import { validationErrorMessage } from '../../../domain/validation';
import type { PayFixedModalProps } from './PayFixedModalProps';
import { track } from '../../../data/usageTracker';

// Confirmación de pago de un fijo (CLAUDE.md §5.3): monto prellenado pero EDITABLE (se guarda
// el real), medio de pago cambiable. Si es abono a deuda, va a la tarjeta destino del fijo.
// Si es la cuota de un crédito (Etapa 2, PR 9, D1), se prellenan sus intereses y seguro, editables:
// salen de la cuenta pero no bajan el saldo del crédito.
export function PayFixedModal({
  open,
  fixed,
  accounts,
  cards,
  loans,
  onClose,
  onConfirm,
}: PayFixedModalProps) {
  if (!fixed) return null;
  return (
    <Modal open={open} title={`Pagar: ${fixed.name}`} onClose={onClose}>
      <PayFixedForm
        key={fixed.id}
        fixed={fixed}
        accounts={accounts}
        cards={cards}
        loans={loans}
        onConfirm={onConfirm}
        onClose={onClose}
      />
    </Modal>
  );
}

type PayFixedFormProps = Omit<PayFixedModalProps, 'open'> & {
  fixed: NonNullable<PayFixedModalProps['fixed']>;
};

function PayFixedForm({ fixed, accounts, cards, loans, onConfirm, onClose }: PayFixedFormProps) {
  const isDebtPayment = fixed.payKind === 'debt_payment';
  // En abono a deuda el origen es una cuenta; en gasto puede ser cuenta o tarjeta. Las cuentas
  // en OTRA MONEDA se excluyen: los fijos son COP y pagarlos desde una cuenta en divisa sería un
  // cambio de moneda, que por ahora es manual, fuera de la app (decisión 2026-07-09).
  const copAccounts = accounts.filter((a) => !a.foreignCurrency);
  const sourceOptions = [
    ...copAccounts.map((a) => ({ value: refToValue({ kind: 'account', id: a.id }), label: a.name })),
    ...(isDebtPayment
      ? []
      : cards.map((c) => ({
          value: refToValue({ kind: 'card', id: c.id }),
          label: `${c.name} (TC)`,
        }))),
  ];
  // Si el medio por defecto del fijo quedó excluido (cuenta en divisa), cae al primero válido.
  const defaultSource = refToValue(fixed.paymentMethod);
  const [amount, setAmount] = useState(String(fixed.budgetedAmount));
  const [source, setSource] = useState(
    sourceOptions.some((o) => o.value === defaultSource)
      ? defaultSource
      : (sourceOptions[0]?.value ?? ''),
  );
  const { busy, error, run } = useAsyncAction();

  // El destino del abono es la tarjeta o el crédito del fijo (resolvemos el kind por el id).
  const targetCard = isDebtPayment ? cards.find((c) => c.id === fixed.debtTargetId) : undefined;
  const targetLoan = isDebtPayment ? loans.find((l) => l.id === fixed.debtTargetId) : undefined;
  const targetName = targetCard?.name ?? targetLoan?.name;
  const debtTarget = targetCard
    ? ({ kind: 'card', id: targetCard.id } as const)
    : targetLoan
      ? ({ kind: 'loan', id: targetLoan.id } as const)
      : null;
  const debtTargetMissing = isDebtPayment && !debtTarget;

  // Intereses y seguro de la cuota de un crédito (D1): siguen al cálculo (saldo × tasa / 12 + seguro,
  // sin pasar del monto) hasta que el dueño los toca; desde ahí manda lo que escribió (el extracto).
  const [typedCost, setTypedCost] = useState<string | null>(null);
  const paymentAmount = Math.round(Number(amount) || 0);
  const suggestedCost = targetLoan ? suggestedFinanceCost(targetLoan, paymentAmount) : 0;
  const costText = typedCost ?? (suggestedCost > 0 ? String(suggestedCost) : '');

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const paymentMethod = valueToRef(source);
    if (!paymentMethod || debtTargetMissing) return;
    const ok = await run(async () => {
      const financeCost = targetLoan ? Math.round(Number(costText) || 0) : 0;
      if (financeCost > paymentAmount) {
        throw new Error(validationErrorMessage('finance_cost_exceeds_amount'));
      }
      await onConfirm({
        amount: paymentAmount,
        paymentMethod,
        debtTarget,
        financeCost: financeCost > 0 ? financeCost : null,
      });
    });
    if (!ok) return;
    // Registro de uso: ¿el valor real difirió del presupuestado? (define si conviene pagar en lote).
    track('fijo_pay', {
      amountChanged: Math.round(Number(amount) || 0) !== fixed.budgetedAmount,
      debtPayment: isDebtPayment,
    });
    onClose();
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1">
        <span className="text-xs text-slate-400">Monto real (COP)</span>
        <MoneyInput
          autoFocus
          value={amount}
          onChange={setAmount}
          className="rounded-xl border border-slate-300 px-4 py-3 text-lg font-semibold outline-none focus:border-slate-500"
        />
        <span className="text-xs text-slate-400">
          Presupuestado: {formatCop(fixed.budgetedAmount)}
        </span>
      </label>

      <SelectField
        label={isDebtPayment ? 'Abonar desde' : 'Medio de pago'}
        value={source}
        onChange={setSource}
        options={sourceOptions}
        placeholder="Selecciona…"
      />

      {isDebtPayment && targetName && (
        <p className="text-xs text-slate-400">Abona a: {targetName}</p>
      )}
      {targetLoan && (
        <LoanCostField value={costText} onChange={setTypedCost} amount={paymentAmount} />
      )}
      {debtTargetMissing && (
        <p className="text-sm text-red-600">
          La deuda destino de este fijo no es una tarjeta ni crédito registrado. No se puede pagar
          todavía.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      <button
        data-track="fijo_pagar_confirmar"
        type="submit"
        disabled={busy || debtTargetMissing}
        className="rounded-xl bg-slate-800 py-3 font-medium text-white disabled:opacity-50"
      >
        Confirmar pago
      </button>
    </form>
  );
}

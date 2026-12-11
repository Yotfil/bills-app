import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { MoneyInput } from '../../components/MoneyInput';
import { DecimalInput } from '../../components/DecimalInput';
import { SelectField } from '../../components/SelectField';
import { useAsyncAction } from '../../hooks/useAsyncAction';
import { useUserCollection } from '../../hooks/useUserCollection';
import { useUsdRateTable } from '../../hooks/useUsdRateTable';
import { useSessionStore } from '../../../store/sessionStore';
import { subscribeAccounts } from '../../../data/accountRepository';
import { subscribeCards } from '../../../data/cardRepository';
import { subscribeLoans } from '../../../data/loanRepository';
import { ADJUSTMENT_CATEGORY_NAME, subscribeCategories } from '../../../data/categoryRepository';
import { subscribeTransactions } from '../../../data/transactionRepository';
import { CuadreStaleError } from '../../../data/cuadreService';
import { track } from '../../../data/usageTracker';
import {
  cuadreDirection,
  cuadreNeedsRecalculation,
  cuadreReasons,
  cuadreRegisteredValue,
  type CuadreSubject,
} from '../../../domain/cuadrar';
import { copPerUnit, foreignToCop, listCurrencyCodes } from '../../../domain/currencyConversion';
import { roundForeign } from '../../../domain/foreignLedger';
import { planRecalculation } from '../../../domain/recalculation';
import { bankCostsCategoryIds } from '../../../domain/reports';
import { amountBucket } from '../../../domain/usage';
import { formatCop, parseDecimal } from '../../../lib/currency';
import { CuadreReasonPicker } from './CuadreReasonPicker';
import { useCuadreSave } from './useCuadreSave';
import { cuadreAmount, cuadreDifference, cuadrePrompt, isCuadreLoss } from './cuadreTexts';
import type {
  Account,
  Category,
  CreditCard,
  CuadreReason,
  Loan,
  Transaction,
} from '../../../domain/types';
import type { CuadrarFormProps } from './CuadrarFormProps';

const OTHER_CATEGORY_NAME = 'Otros';

// El contenido de la hoja de Cuadrar (Etapa 2, PR 11; maqueta "Cuadrar"): monto real → "faltan / sobran
// X" → a qué se debió (D5) → Cuadrar. Lo explicado queda como el movimiento normal que es; "No sé", como
// diferencia sin explicar. Sin diferencia, "Listo" solo marca la fecha del cuadre.
//
// Lee la entidad VIVA (suscripción): si otro dispositivo o un movimiento nuevo la cambia mientras la hoja
// está abierta, la diferencia se recalcula sola. Al confirmar, el servicio la relee y no cuadra si ya no
// dice lo que se mostró.
export function CuadrarForm({ target, onClose }: CuadrarFormProps) {
  const uid = useSessionStore((s) => s.user?.uid);
  const navigate = useNavigate();
  const { table } = useUsdRateTable();
  const accounts = useUserCollection<Account>(subscribeAccounts);
  const cards = useUserCollection<CreditCard>(subscribeCards);
  const loans = useUserCollection<Loan>(subscribeLoans);
  const { items: categories } = useUserCollection<Category>(subscribeCategories);
  const transactions = useUserCollection<Transaction>(subscribeTransactions);
  const { save } = useCuadreSave();
  const { busy, error, run } = useAsyncAction();

  const subject = findSubject(target, accounts.items, cards.items, loans.items);
  // Una cuenta se cuadra en su moneda; una tarjeta, en pesos o en la divisa que se elija; un crédito, en
  // pesos. '' = pesos.
  const [cardCurrency, setCardCurrency] = useState('');
  const currency =
    subject?.kind === 'account'
      ? (subject.entity.foreignCurrency ?? null)
      : subject?.kind === 'card' && cardCurrency
        ? cardCurrency
        : null;

  const [realValue, setRealValue] = useState('');
  const [chosenReason, setChosenReason] = useState<CuadreReason | null>(null);
  const [expenseCategoryId, setExpenseCategoryId] = useState<string | null>(null);
  const [note, setNote] = useState('');

  // D15: si la caché de lo que se cuadra no coincide con sus movimientos, la diferencia no sería solo la
  // del banco. Se avisa y se ofrece Recalcular (no se bloquea: el dueño decide).
  const loadingAll = accounts.loading || cards.loading || loans.loading || transactions.loading;
  // (El React Compiler memoiza este cálculo: solo se rehace cuando cambian los datos.)
  const needsRecalculation =
    !loadingAll &&
    cuadreNeedsRecalculation(
      planRecalculation({
        accounts: accounts.items,
        cards: cards.items,
        loans: loans.items,
        transactions: transactions.items,
      }),
      target,
      currency,
    );

  if (!subject) {
    return <p className="text-sm text-slate-400">{loadingAll ? 'Cargando…' : 'Ya no existe.'}</p>;
  }

  const kind = subject.kind;
  const registered = cuadreRegisteredValue(subject, currency);
  const rate = currency && table ? copPerUnit(table, currency) : null;

  const real = currency
    ? parseDecimal(realValue)
    : realValue === ''
      ? null
      : Math.round(Number(realValue) || 0);
  const direction = real === null ? null : cuadreDirection(registered, real);
  // La tasa del día solo hace falta si hay diferencia (el movimiento lleva su COP). "Cuadra perfecto"
  // se confirma igual sin conexión.
  const missingRate = direction !== null && currency !== null && rate === null;
  const difference = real === null ? 0 : Math.abs(roundForeign(real - registered));
  const differenceCop = currency && rate ? Math.max(1, foreignToCop(difference, rate)) : difference;

  const reasons = direction ? cuadreReasons({ kind, direction, foreign: currency !== null }) : [];
  // Si la diferencia cambió de lado (el dueño corrigió el monto), un motivo del otro lado ya no vale.
  const reason = chosenReason && reasons.includes(chosenReason) ? chosenReason : null;

  const adjustmentId =
    categories.find((c) => c.isSystem && c.name === ADJUSTMENT_CATEGORY_NAME)?.id ?? null;
  const bankCostsId = [...bankCostsCategoryIds(categories)][0] ?? null;
  const spendCategories = categories.filter((c) => !c.archived && !c.isSystem);
  const expenseCategory =
    expenseCategoryId ??
    spendCategories.find((c) => c.name === OTHER_CATEGORY_NAME)?.id ??
    spendCategories[0]?.id ??
    null;

  const currencyOptions = (table ? listCurrencyCodes(table) : [])
    .filter((code) => code !== 'COP')
    .map((code) => ({ value: code, label: code }));

  const differenceText = currency
    ? `${cuadreAmount(difference, currency)}${rate ? ` (≈ ${formatCop(differenceCop)})` : ''}`
    : formatCop(difference);

  function changeCardCurrency(value: string) {
    setCardCurrency(value);
    setRealValue(''); // lo registrado cambia con la moneda
    setChosenReason(null);
  }

  function toastMessage(): string {
    const word = kind === 'loan' ? 'Cuadrado' : 'Cuadrada'; // un crédito es masculino
    if (direction === null) return `${target.name} ${word.toLowerCase()}`;
    const amount = cuadreAmount(difference, currency);
    return reason === 'unknown'
      ? `${word} · ${amount} sin explicar`
      : `${word} · ${amount} quedó registrado`;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!uid || real === null || missingRate || (direction !== null && !reason)) return;
    const ok = await run(async () => {
      try {
        await save(
          uid,
          {
            entity: { kind: target.kind, id: target.id },
            currency,
            shownRegistered: registered,
            real,
            reason: direction === null ? null : reason,
            rateToCop: rate,
            categories: { adjustment: adjustmentId, bankCosts: bankCostsId },
            expenseCategoryId: reason === 'unrecorded_expense' ? expenseCategory : null,
            note,
          },
          toastMessage(),
        );
      } catch (err) {
        if (err instanceof CuadreStaleError) track('reconcile_stale', { entity: kind });
        throw err;
      }
    });
    if (!ok) return;
    if (direction === null) {
      track('reconcile_match', { entity: kind });
    } else {
      // Misma forma de siempre (dirección, rango, nota) más el motivo y qué se cuadró (§5.12).
      track('reconcile', {
        direction,
        amountBucket: currency ? 'divisa' : amountBucket(difference),
        hasNote: note.trim().length > 0,
        reason,
        entity: kind,
      });
    }
    onClose();
  }

  function goRecalculate() {
    onClose();
    navigate('/mas');
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      {kind === 'card' && (
        <SelectField
          label="Moneda de la deuda"
          value={cardCurrency}
          onChange={changeCardCurrency}
          options={currencyOptions}
          placeholder="COP (pesos)"
        />
      )}

      <p className="text-sm text-slate-500">
        {cuadrePrompt(kind, cuadreAmount(registered, currency))}
      </p>

      {needsRecalculation && (
        <div role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-700">
          <p>
            Los movimientos de {target.name} no coinciden con su saldo guardado. Recalcula los
            saldos antes de cuadrar, para que la diferencia sea solo la del banco.
          </p>
          <button
            data-track="cuadrar_ir_recalcular"
            type="button"
            onClick={goRecalculate}
            className="mt-2 font-medium underline"
          >
            Ir a Recalcular saldos
          </button>
        </div>
      )}

      {missingRate && (
        <p role="status" className="text-sm text-amber-600">
          Sin la tasa del día para {currency} no se puede cuadrar en esa moneda. Revisa tu conexión
          e intenta de nuevo.
        </p>
      )}

      <label className="flex flex-col gap-1">
        <span className="text-xs text-slate-400">
          {kind === 'account' ? 'Saldo real' : 'Deuda real'} ({currency ?? 'COP'})
        </span>
        {currency ? (
          <DecimalInput
            autoFocus
            value={realValue}
            onChange={setRealValue}
            className="rounded-xl border border-slate-300 px-4 py-3 text-lg font-semibold outline-none focus:border-slate-500"
          />
        ) : (
          <MoneyInput
            autoFocus
            value={realValue}
            onChange={setRealValue}
            className="rounded-xl border border-slate-300 px-4 py-3 text-lg font-semibold outline-none focus:border-slate-500"
          />
        )}
      </label>

      {real !== null && direction === null && (
        <p className="font-medium text-emerald-600">Cuadra perfecto ✓</p>
      )}

      {direction !== null && (
        <>
          <p className="font-medium text-slate-700">
            <span className={isCuadreLoss(kind, direction) ? 'text-amber-600' : 'text-emerald-600'}>
              {cuadreDifference(kind, direction, differenceText)}
            </span>
            . ¿Qué fue?
          </p>
          <CuadreReasonPicker
            kind={kind}
            reasons={reasons}
            value={reason}
            onChange={setChosenReason}
          />
        </>
      )}

      {reason === 'unrecorded_expense' && (
        <SelectField
          label="Categoría del gasto"
          value={expenseCategory ?? ''}
          onChange={(value) => setExpenseCategoryId(value || null)}
          options={spendCategories.map((c) => ({ value: c.id, label: `${c.icon} ${c.name}` }))}
          placeholder="Elige una categoría"
        />
      )}

      {direction !== null && (
        <input
          placeholder="Nota (opcional)"
          aria-label="Nota"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-slate-500"
        />
      )}

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      {real !== null && (
        <button
          data-track={direction === null ? 'cuadrar_listo' : 'cuadrar_confirmar'}
          type="submit"
          disabled={busy || missingRate || (direction !== null && !reason)}
          className="rounded-xl bg-slate-800 py-3 font-medium text-white disabled:opacity-50"
        >
          {direction === null ? 'Listo' : 'Cuadrar'}
        </button>
      )}
    </form>
  );
}

/** La entidad viva que se cuadra, con su tipo; null mientras carga o si ya no existe. */
function findSubject(
  target: CuadrarFormProps['target'],
  accounts: Account[],
  cards: CreditCard[],
  loans: Loan[],
): CuadreSubject | null {
  if (target.kind === 'account') {
    const entity = accounts.find((a) => a.id === target.id);
    return entity ? { kind: 'account', entity } : null;
  }
  if (target.kind === 'card') {
    const entity = cards.find((c) => c.id === target.id);
    return entity ? { kind: 'card', entity } : null;
  }
  const entity = loans.find((l) => l.id === target.id);
  return entity ? { kind: 'loan', entity } : null;
}

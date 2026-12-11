import { useState, type FormEvent } from 'react';
import { SelectField } from '../components/SelectField';
import { MoneyInput } from '../components/MoneyInput';
import { DecimalInput } from '../components/DecimalInput';
import { CardDebtPaymentFields } from './CardDebtPaymentFields';
import { LoanCostField } from '../components/LoanCostField';
import type { TransactionFormProps } from './TransactionFormProps';
import { useUserCollection } from '../hooks/useUserCollection';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { useCaptureMetrics } from '../hooks/useCaptureMetrics';
import { useQueuedTransactionSave } from '../hooks/useQueuedTransactionSave';
import { useUsdRateTable } from '../hooks/useUsdRateTable';
import { useSessionStore } from '../../store/sessionStore';
import { useEntryPrefsStore, type EntryType } from '../../store/entryPrefsStore';
import { subscribeAccounts } from '../../data/accountRepository';
import { subscribeCards } from '../../data/cardRepository';
import { subscribeCategories } from '../../data/categoryRepository';
import { subscribeLoans } from '../../data/loanRepository';
import { subscribeBudgets } from '../../data/budgetRepository';
import {
  buildManualTransactionDraft,
  defaultConcept,
  ENTRY_TYPE_LABELS,
} from '../../domain/transactionDraft';
import { validateTransaction, validationErrorMessage } from '../../domain/validation';
import { cardPaymentCurrencies } from '../../domain/cardDebtPayment';
import { cuadreAfterEdit } from '../../domain/cuadrar';
import { cuadreReasonLabel } from './cuadrar/cuadreTexts';
import { buildEntityNameLookup } from '../../lib/entityRef';
import { CARD_REFUND_CONCEPT, isCardRefund } from '../../domain/cardRefund';
import {
  accountCurrencyErrorMessage,
  accountSideCurrency,
  checkAccountCurrencies,
  type AccountSide,
} from '../../domain/accountCurrency';
import {
  dayStartMillis,
  fromDateInputValue,
  isDateInputValue,
  nowTimestamp,
  toDateInputValue,
  todayIsoDate,
} from '../../lib/date';
import { amountBucket } from '../../domain/usage';
import { formatCop, formatForeignAmount, parseDecimal } from '../../lib/currency';
import { copPerUnit, foreignToCop, listCurrencyCodes } from '../../domain/currencyConversion';
import type { BoostRow } from './BoostRow';
import type {
  Account,
  Budget,
  Category,
  CreditCard,
  EntityRef,
  LedgerEntityKind,
  Loan,
  TransactionDraft,
} from '../../domain/types';

const refToValue = (ref: EntityRef | null): string => (ref ? `${ref.kind}:${ref.id}` : '');
function valueToRef(value: string): EntityRef | null {
  if (!value) return null;
  const [kind, id] = value.split(':');
  return { kind: kind as LedgerEntityKind, id: id ?? '' };
}

export function TransactionForm({ existing, prefill, onDone }: TransactionFormProps) {
  const uid = useSessionStore((s) => s.user?.uid);
  const { items: accounts, loading: accountsLoading } =
    useUserCollection<Account>(subscribeAccounts);
  const { items: cards, loading: cardsLoading } = useUserCollection<CreditCard>(subscribeCards);
  const { items: loans, loading: loansLoading } = useUserCollection<Loan>(subscribeLoans);
  const { items: categories } = useUserCollection<Category>(subscribeCategories);
  const { items: budgets } = useUserCollection<Budget>(subscribeBudgets);
  const rememberPrefs = useEntryPrefsStore((s) => s.remember);
  const refsByType = useEntryPrefsStore((s) => s.refsByType);
  const { saveNew, saveEdit } = useQueuedTransactionSave();

  const activeAccounts = accounts.filter((a) => !a.archived);
  const entityName = buildEntityNameLookup({ accounts, cards, loans });
  const activeCards = cards.filter((c) => !c.archived);
  const activeLoans = loans.filter((l) => !l.archived);
  const spendCategories = categories.filter((c) => !c.archived && !c.isSystem);

  const isEdit = !!existing;
  // Los ajustes (reconciliación, §5.7) no se capturan a mano; pero un ajuste creado por accidente en
  // la entidad equivocada sí debe poder corregirse: se edita conservando su tipo, su categoría de
  // sistema y su dirección, dejando cambiar monto, cuenta/medio (cuenta, tarjeta o crédito), nota y
  // fecha. No pasa por el builder manual (que no contempla 'adjustment').
  const isAdjustment = existing?.type === 'adjustment';
  // Un movimiento que creó Cuadrar (Etapa 2, PR 11; decisión del dueño 2026-12-10) se edita en monto,
  // fecha y nota (y la categoría si fue "Gasto que no anoté"). Tipo, cuenta y motivo quedan fijos: para
  // cambiar el motivo se borra y se cuadra otra vez.
  const cuadreReason = existing?.cuadre ?? null;
  const isCuadre = cuadreReason !== null;
  const cuadreEntity = existing ? (existing.source ?? existing.destination) : null;
  // Un movimiento nuevo SIEMPRE abre en gasto (§5.4), con el medio del último gasto. Al cambiar de
  // tipo se prellena el medio/destino del último movimiento de ESE tipo (ver `changeType`).
  // Desde "Más opciones" de Anotar llega lo que ya se había escrito (`prefill`) y se respeta. Un medio
  // que Anotar no ofrecía (p.ej. una cuenta en divisa) llega vacío: aquí se propone el recordado.
  const initialType: EntryType = (existing?.type as EntryType) ?? prefill?.type ?? 'expense';
  const [type, setType] = useState<EntryType>(initialType);
  const [amount, setAmount] = useState(
    existing ? String(existing.amount) : (prefill?.amount ?? ''),
  );
  const [categoryId, setCategoryId] = useState<string | null>(
    existing ? existing.categoryId : (prefill?.categoryId ?? null),
  );
  const [pickedSource, setSource] = useState<EntityRef | null>(
    existing ? existing.source : (prefill?.source ?? refsByType[initialType]?.source ?? null),
  );
  const [pickedDestination, setDestination] = useState<EntityRef | null>(
    existing
      ? existing.destination
      : (prefill?.destination ?? refsByType[initialType]?.destination ?? null),
  );
  // Un medio RECORDADO puede haberse archivado después (p.ej. un crédito ya pagado). El selector solo
  // lista los activos, así que se vería vacío mientras el estado seguiría apuntando al archivado y el
  // movimiento se guardaría ahí sin que se note. En un movimiento nuevo, un medio que ya no está
  // activo cuenta como "sin elegir". Al editar se respeta el del movimiento (puede ser histórico), y
  // mientras cargan las listas no se descarta nada.
  const entitiesLoaded = !accountsLoading && !cardsLoading && !loansLoading;
  // Lo que decide la moneda de un movimiento: las cuentas (la suya) y las tarjetas (sus deudas).
  const currenciesLoaded = !accountsLoading && !cardsLoading;
  function usableRef(ref: EntityRef | null): EntityRef | null {
    if (!ref || isEdit || !entitiesLoaded) return ref;
    const actives =
      ref.kind === 'account' ? activeAccounts : ref.kind === 'card' ? activeCards : activeLoans;
    return actives.some((entity) => entity.id === ref.id) ? ref : null;
  }
  const source = usableRef(pickedSource);
  const destination = usableRef(pickedDestination);
  const [concept, setConcept] = useState(existing?.concept ?? prefill?.concept ?? '');
  const [dateValue, setDateValue] = useState(
    existing
      ? toDateInputValue(existing.date)
      : (prefill?.date ?? toDateInputValue(nowTimestamp())),
  );
  const [hormiga, setHormiga] = useState(
    existing ? existing.tags.includes('hormiga') : (prefill?.hormiga ?? false),
  );
  const [note, setNote] = useState(existing?.note ?? '');
  // Aumentos de presupuesto desde un ingreso (§5.9). Prellena desde el ingreso al editar.
  const [boosts, setBoosts] = useState<BoostRow[]>(
    existing?.budgetBoosts?.map((b) => ({
      budgetId: b.budgetId,
      month: b.month,
      amount: String(b.amount),
    })) ?? [],
  );
  // Movimiento EN DIVISA (decisión 2026-07-09): si la cuenta del movimiento vive en otra
  // moneda, el monto se captura en ESA moneda y el COP guardado es la conversión del día.
  // La cuenta "del movimiento" es el destino en un ingreso y el origen en un gasto o una
  // transferencia (las cuentas en divisa son monomoneda; con tarjeta nunca hay modo divisa).
  const [foreignText, setForeignText] = useState(
    existing?.foreignAmount != null ? String(existing.foreignAmount) : '',
  );
  // Transferencia CROSS-MONEDA (cuentas en distinta moneda): montos manuales por lado. Se prellenan
  // desde el movimiento (independiente de la carga async de cuentas): la pata de origen usa su
  // divisa o su COP, y la de destino igual.
  const isCrossExisting = existing?.destinationAmount != null;
  const [outText, setOutText] = useState(
    isCrossExisting ? String(existing!.foreignAmount ?? existing!.amount) : '',
  );
  const [inText, setInText] = useState(
    isCrossExisting
      ? String(existing!.destinationForeignAmount ?? existing!.destinationAmount)
      : '',
  );
  // Gasto con tarjeta que cobra en divisa (tarjeta mixta, 2026-07-07): el usuario elige si ESTE
  // Moneda elegida para un gasto con TARJETA (tarjeta multimoneda, 2026-07-07): '' = COP, o el código
  // de la divisa (USD, EUR…). Cualquier tarjeta puede cobrar en cualquier moneda. Se prellena con la
  // moneda del gasto editado.
  const [expenseCurrency, setExpenseCurrency] = useState(
    existing?.type === 'expense' && existing.source?.kind === 'card'
      ? (existing.foreignCurrency ?? '')
      : '',
  );
  // Abono a la deuda en divisa de una tarjeta (Etapa 2, PR 7, D3): '' = a la deuda en pesos, o la
  // divisa elegida, y lo abonado en ella (del extracto). Se prellenan desde el abono editado.
  const editsForeignPayment = existing?.type === 'debt_payment';
  const [paymentCurrency, setPaymentCurrency] = useState(
    editsForeignPayment ? (existing.destinationForeignCurrency ?? '') : '',
  );
  const [paymentForeignText, setPaymentForeignText] = useState(
    editsForeignPayment && existing.destinationForeignAmount != null
      ? String(existing.destinationForeignAmount)
      : '',
  );
  // Intereses y seguro de un abono a un crédito (Etapa 2, PR 9, D1): salen de la cuenta pero no bajan el
  // saldo. Al editar se parte de lo anotado en ESE crédito: sin esto, guardar bajaría el crédito por el
  // abono entero sin aviso. Un abono nuevo desde aquí parte sin intereses: suele ser un abono suelto a
  // capital (la cuota se paga desde Créditos o Fijos, que sí los prellenan).
  function recordedFinanceCost(target: EntityRef | null): string {
    return existing?.type === 'debt_payment' &&
      existing.destination?.kind === 'loan' &&
      target?.kind === 'loan' &&
      target.id === existing.destination.id &&
      existing.financeCost
      ? String(existing.financeCost)
      : '';
  }
  const [financeCostText, setFinanceCostText] = useState(() =>
    recordedFinanceCost(existing?.destination ?? null),
  );
  const { busy, error, setError, run } = useAsyncAction();
  // Registro de uso: mide cuánto tarda anotar y qué campos se tocan (no guarda concepto ni monto).
  // Abierto desde "Más opciones" de Anotar (llega con lo ya escrito): se mide aparte de la línea base.
  const surface = prefill ? 'mas_opciones' : undefined;
  const metrics = useCaptureMetrics(existing ? 'edit' : 'new', { surface });
  // Error de una comprobación previa del formulario. Al registro va un código fijo, NUNCA el
  // mensaje: algunos mensajes incluyen el nombre de la cuenta.
  // Devolución o cashback (D4 y D14): un ingreso que llega a una TARJETA baja su deuda.
  const isRefund = isCardRefund({ type, destination });
  // Concepto que se guarda si el dueño no escribe uno.
  const fallbackConcept = (categoryName?: string) =>
    isRefund ? CARD_REFUND_CONCEPT : defaultConcept(type, categoryName);
  // ¿El concepto lo escribió el dueño? Si queda vacío se guarda el nombre de la categoría (o el del
  // tipo), y al editar ese texto vuelve prellenado: no cuenta como concepto escrito.
  const isTypedConcept = (text: string) => {
    const value = text.trim();
    if (value === '' || value === fallbackConcept()) return false;
    // Al editar un ingreso y cambiarle el destino (cuenta ↔ tarjeta), el texto prellenado es el
    // concepto por defecto del OTRO caso: tampoco lo escribió el dueño.
    if (type === 'income' && (value === defaultConcept(type) || value === CARD_REFUND_CONCEPT)) {
      return false;
    }
    return !spendCategories.some((category) => category.name === value);
  };
  const failCheck = (message: string) => {
    metrics.failed('form_check');
    setError(message);
  };
  const { table } = useUsdRateTable();

  // Moneda con que el movimiento usa la cuenta de cada lado (null = COP o no es cuenta). La decide el
  // dominio con el mismo criterio de la regla de moneda: al EDITAR, un lado que conserva su tipo y su
  // cuenta conserva la moneda con que se anotó (un movimiento viejo en pesos sobre una cuenta en
  // dólares se corrige tal como está); al cambiar de cuenta o de tipo manda la moneda de la cuenta.
  // Se pasan TODAS las cuentas, también las archivadas.
  const accountById = (id: string): Account | null => accounts.find((a) => a.id === id) ?? null;
  const currencyOnSide = (side: AccountSide, ref: EntityRef | null): string | null =>
    accountSideCurrency(type, side, ref, accounts, existing ?? null);
  // La cuenta "del movimiento" fija la moneda del monto: el destino en un ingreso y el origen en un
  // gasto o una transferencia.
  const entryAccountCurrency =
    type === 'income'
      ? currencyOnSide('destination', destination)
      : type === 'expense' || type === 'transfer'
        ? currencyOnSide('source', source)
        : null;
  // ¿El gasto usa una tarjeta? (entonces se ofrece elegir la moneda).
  const isCardExpense = type === 'expense' && source?.kind === 'card';
  // La divisa de captura: la de la cuenta del movimiento (monomoneda), o la moneda elegida para un
  // gasto con tarjeta. `null` = COP. Toda la maquinaria de abajo (DecimalInput, conversión, patch) la usa.
  const entryCurrency =
    entryAccountCurrency ?? (isCardExpense && expenseCurrency ? expenseCurrency : null);
  // Opciones de moneda del gasto (sin COP: COP = placeholder). Conserva la moneda ya elegida si la
  // tabla no está (offline), para no perderla al editar.
  const currencyCodes = table ? listCurrencyCodes(table).filter((c) => c !== 'COP') : [];
  const expenseCurrencyOptions = (
    expenseCurrency && !currencyCodes.includes(expenseCurrency)
      ? [expenseCurrency, ...currencyCodes]
      : currencyCodes
  ).map((c) => ({ value: c, label: c }));
  const entryRate = entryCurrency && table ? copPerUnit(table, entryCurrency) : null;
  const parsedForeign = entryCurrency ? parseDecimal(foreignText) : null;
  // COP derivado del monto en divisa (es el `amount` que se guarda).
  const foreignCop =
    entryRate !== null && parsedForeign !== null ? foreignToCop(parsedForeign, entryRate) : null;
  // El monto de un ajuste en divisa no se edita a mano (nace de reconciliar): se re-reconcilia.
  const foreignAdjustment = isAdjustment && existing?.foreignAmount != null;

  const activeBudgets = budgets.filter((b) => !b.archived && b.active);
  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name ?? 'Categoría';

  // El total asignado a presupuestos no puede exceder el monto del ingreso (§5.9).
  const boostsTotal = boosts.reduce((sum, r) => sum + (Math.round(Number(r.amount)) || 0), 0);
  const incomeAmount = entryCurrency ? (foreignCop ?? 0) : Math.round(Number(amount)) || 0;
  // Una devolución no es plata nueva: no ofrece subir presupuestos (y los que se hubieran agregado
  // antes no viajan ni bloquean).
  const offersBoosts = type === 'income' && !isRefund && !isCuadre;
  const boostsExceedIncome = offersBoosts && boostsTotal > incomeAmount;

  const accountOf = (ref: EntityRef | null): Account | null =>
    ref?.kind === 'account' ? accountById(ref.id) : null;

  // Transferencia entre cuentas de DISTINTA moneda: se capturan dos montos manuales (lo que sale
  // del origen y lo que entra al destino), cada uno en la moneda de su cuenta. El cambio real (la
  // tasa) lo define la operación del usuario, no la tasa del día.
  const sourceCurrency = currencyOnSide('source', source);
  const destCurrency = currencyOnSide('destination', destination);
  const sourceAccount = accountOf(source);
  const destAccount = accountOf(destination);
  const crossCurrency =
    type === 'transfer' && !!source && !!destination && sourceCurrency !== destCurrency;

  // Abono a una tarjeta con deuda en divisa (D3): se elige a qué deuda va. Se busca entre TODAS las
  // tarjetas (al editar puede estar archivada). La moneda con que se anotó el abono editado se ofrece
  // mientras siga en la misma tarjeta, aunque esa deuda ya esté en cero. Si la tarjeta elegida no
  // tiene la moneda que quedó elegida, el abono es en pesos.
  const paymentCard =
    type === 'debt_payment' && destination?.kind === 'card'
      ? (cards.find((c) => c.id === destination.id) ?? null)
      : null;
  const recordedPaymentCurrency =
    editsForeignPayment &&
    existing.destination?.kind === 'card' &&
    existing.destination.id === paymentCard?.id
      ? (existing.destinationForeignCurrency ?? null)
      : null;
  const paymentCurrencies = cardPaymentCurrencies(paymentCard, recordedPaymentCurrency);
  const paysLoan = type === 'debt_payment' && destination?.kind === 'loan';
  const foreignPaymentCurrency = paymentCurrencies.includes(paymentCurrency)
    ? paymentCurrency
    : null;

  // Montos por lado según su moneda (divisa → decimal; COP → entero).
  const outForeign = crossCurrency && sourceCurrency ? parseDecimal(outText) : null;
  const inForeign = crossCurrency && destCurrency ? parseDecimal(inText) : null;
  const outCopRaw = crossCurrency && !sourceCurrency ? Math.round(Number(outText) || 0) : null;
  const inCopRaw = crossCurrency && !destCurrency ? Math.round(Number(inText) || 0) : null;
  const crossSourceRate = sourceCurrency && table ? copPerUnit(table, sourceCurrency) : null;
  const crossDestRate = destCurrency && table ? copPerUnit(table, destCurrency) : null;

  // Tasa implícita (solo cuando un lado es COP): ayuda al usuario a ver a cuánto le quedó el cambio.
  const impliedRateLabel = (() => {
    if (!crossCurrency) return null;
    if (!destCurrency && sourceCurrency && outForeign && inCopRaw) {
      return `≈ ${formatCop(Math.round(inCopRaw / outForeign))} por ${sourceCurrency}`;
    }
    if (!sourceCurrency && destCurrency && inForeign && outCopRaw) {
      return `≈ ${formatCop(Math.round(outCopRaw / inForeign))} por ${destCurrency}`;
    }
    return null;
  })();

  // Las transferencias pueden ser entre cuentas de la misma moneda (monto único) o de distinta
  // moneda (montos manuales por lado). Al cambiar el origen, solo se limpia el destino si quedó
  // siendo la MISMA cuenta (no se transfiere a sí misma).
  function handleSourceChange(value: string) {
    const ref = valueToRef(value);
    setSource(ref);
    if (
      type === 'transfer' &&
      ref?.kind === 'account' &&
      destination?.kind === 'account' &&
      ref.id === destination.id
    ) {
      setDestination(null);
    }
  }

  // "A la deuda en USD" se elige para UNA tarjeta en ESTE abono. Al cambiar de tarjeta o de tipo se
  // vuelve al punto de partida: si no, al regresar reaparecería elegida con el monto anterior y se
  // guardaría en dólares sin que el dueño lo haya pedido. El punto de partida es la deuda en pesos;
  // al editar un abono, en SU tarjeta es lo que ya tenía anotado (pesos o los dólares del extracto).
  function resetDebtCurrency(target: EntityRef | null) {
    const recorded =
      existing?.type === 'debt_payment' &&
      existing.destination?.kind === 'card' &&
      target?.kind === 'card' &&
      target.id === existing.destination.id
        ? existing
        : null;
    setPaymentCurrency(recorded?.destinationForeignCurrency ?? '');
    setPaymentForeignText(
      recorded?.destinationForeignAmount != null ? String(recorded.destinationForeignAmount) : '',
    );
  }
  function handleDebtTargetChange(value: string) {
    const target = valueToRef(value);
    setDestination(target);
    resetDebtCurrency(target);
    setFinanceCostText(recordedFinanceCost(target)); // los intereses son de ESE crédito
  }

  // Cambiar de tipo en un movimiento NUEVO prellena lo recordado de ese tipo (p.ej. la cuenta a la
  // que suele entrar un ingreso). Si no hay nada recordado, se conserva el origen y se limpia el
  // destino (el de otro tipo no aplica: un ingreso entra a una cuenta, un abono va a una deuda).
  function changeType(next: EntryType) {
    // Re-tocar el tipo activo no debe pisar el medio que el dueño ya cambió a mano.
    if (next === type) return;
    setType(next);
    // Al editar, el destino se conserva: la deuda vuelve a lo que el abono tenía anotado.
    resetDebtCurrency(isEdit ? destination : null);
    setFinanceCostText(recordedFinanceCost(isEdit ? destination : null));
    if (isEdit) return;
    const remembered = refsByType[next];
    if (remembered) setSource(remembered.source);
    setDestination(remembered?.destination ?? null);
  }

  const addBoost = () =>
    setBoosts((prev) => [...prev, { budgetId: '', month: dateValue.slice(0, 7), amount: '' }]);
  const updateBoost = (i: number, patch: Partial<BoostRow>) =>
    setBoosts((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const removeBoost = (i: number) => setBoosts((prev) => prev.filter((_, idx) => idx !== i));

  // Opciones de medio de pago según el tipo (§11). Cálculo plano y barato (listas cortas):
  // el React Compiler memoiza solo, sin useMemo manual.
  const sourceOptions = (() => {
    const accountOpts = activeAccounts.map((a) => ({
      value: refToValue({ kind: 'account', id: a.id }),
      label: a.name,
    }));
    const cardOpts = activeCards.map((c) => ({
      value: refToValue({ kind: 'card', id: c.id }),
      label: `${c.name} (TC)`,
    }));
    // Un ajuste reconcilia una cuenta, una tarjeta o un crédito (§5.7) y solo se mueve a otra entidad
    // del MISMO tipo: su dirección significa cosas distintas en un saldo y en una deuda, y su moneda
    // es la de esa entidad. Entre cuentas, la regla de moneda revisa el cambio al guardar.
    if (isAdjustment) {
      if (existing?.source?.kind === 'card') return cardOpts;
      if (existing?.source?.kind === 'loan') {
        return activeLoans.map((l) => ({
          value: refToValue({ kind: 'loan', id: l.id }),
          label: `${l.name} (crédito)`,
        }));
      }
      return accountOpts;
    }
    if (type === 'expense') {
      return [...accountOpts, ...cardOpts];
    }
    // Abono a deuda: solo cuentas en pesos (§5.1). También el abono a la deuda en dólares de una
    // tarjeta sale de una cuenta en pesos: los dólares abonados van en la pata de destino (D3).
    if (type === 'debt_payment') {
      return activeAccounts
        .filter((a) => !a.foreignCurrency)
        .map((a) => ({ value: refToValue({ kind: 'account', id: a.id }), label: a.name }));
    }
    return accountOpts; // una transferencia sale de una cuenta (un ingreso no tiene origen)
  })();

  // Un ingreso entra a una cuenta; a una tarjeta, solo como devolución o cashback (D4). Al editar una
  // devolución de una tarjeta ya archivada, esa tarjeta se sigue ofreciendo: si no, el selector se
  // vería vacío y se guardaría ahí sin que se note.
  const incomeDestinationOptions = [
    ...activeAccounts.map((a) => ({
      value: refToValue({ kind: 'account', id: a.id }),
      label: a.name,
    })),
    ...cards
      .filter((c) => !c.archived || (destination?.kind === 'card' && destination.id === c.id))
      .map((c) => ({
        value: refToValue({ kind: 'card', id: c.id }),
        label: `${c.name} (TC · devolución)`,
      })),
  ];

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    // Sin las cuentas no se sabe su moneda: guardar ahora podría dejar en pesos un movimiento en
    // dólares. Sin las tarjetas no se sabe a qué deuda va un abono: uno a la deuda en dólares se
    // guardaría a la de pesos. (El botón ya está deshabilitado mientras cargan.)
    if (!uid || !currenciesLoaded) return;
    setError(null);
    if (boostsExceedIncome) return; // los aumentos no pueden exceder el ingreso (mensaje inline)
    // El campo de fecha se puede vaciar; sin esto el movimiento quedaría fechado en 1900.
    if (!isDateInputValue(dateValue)) {
      setError('Elige la fecha del movimiento.');
      return;
    }

    let draft: TransactionDraft;

    if (isAdjustment && existing) {
      // El ajuste conserva su tipo, su categoría de sistema y su dirección; solo cambian monto,
      // cuenta, nota y fecha. No pasa por el builder manual (no contempla 'adjustment').
      draft = {
        date: fromDateInputValue(dateValue),
        concept: concept.trim() || existing.concept,
        type: 'adjustment',
        amount: Math.round(Number(amount) || 0),
        categoryId: existing.categoryId,
        source,
        destination: null,
        adjustmentDirection: existing.adjustmentDirection,
        tags: [],
        note: note.trim() ? note.trim() : null,
        fixedMonthlyId: null,
        periodMonth: null,
        // Un ajuste en divisa CONSERVA su monto original: si se perdiera aquí, editar la
        // nota/fecha revertiría el foreignAmount de la cuenta sin reaplicarlo.
        foreignCurrency: existing.foreignCurrency ?? null,
        foreignAmount: existing.foreignAmount ?? null,
      };
    } else if (crossCurrency) {
      // Transferencia entre cuentas de DISTINTA moneda: dos montos manuales. Cada pata mueve la
      // fuente de verdad de SU cuenta (divisa → foreignAmount; COP → cachedBalance).
      const outVal = sourceCurrency ? outForeign : outCopRaw;
      const inVal = destCurrency ? inForeign : inCopRaw;
      if (outVal === null || outVal <= 0) {
        failCheck(
          `Ingresa cuánto sale de ${sourceAccount?.name ?? 'la cuenta origen'} en ${sourceCurrency ?? 'COP'}.`,
        );
        return;
      }
      if (inVal === null || inVal <= 0) {
        failCheck(
          `Ingresa cuánto entra a ${destAccount?.name ?? 'la cuenta destino'} en ${destCurrency ?? 'COP'}.`,
        );
        return;
      }
      // COP de cada pata: si un lado es COP, su monto es el valor REAL de la operación y ancla a
      // ambas patas (el ledger COP queda en neto cero). Si ambas son divisa, se usa la tasa del día.
      let sourceLegCop: number;
      let destLegCop: number;
      if (!destCurrency) {
        sourceLegCop = inCopRaw!;
        destLegCop = inCopRaw!;
      } else if (!sourceCurrency) {
        sourceLegCop = outCopRaw!;
        destLegCop = outCopRaw!;
      } else {
        if (crossSourceRate === null || crossDestRate === null) {
          failCheck('No hay tasa del día para convertir ambas monedas. Revisa tu conexión.');
          return;
        }
        sourceLegCop = foreignToCop(outForeign!, crossSourceRate);
        destLegCop = foreignToCop(inForeign!, crossDestRate);
      }
      const built = buildManualTransactionDraft({
        type: 'transfer',
        amount: sourceLegCop,
        date: fromDateInputValue(dateValue),
        concept: concept || defaultConcept('transfer'),
        categoryId: null,
        source,
        destination,
        hormiga: false,
        note,
      });
      draft = {
        ...built,
        periodMonth: existing?.periodMonth ?? null,
        foreignCurrency: sourceCurrency,
        foreignAmount: sourceCurrency ? outForeign : null,
        destinationAmount: destLegCop,
        destinationForeignCurrency: destCurrency,
        destinationForeignAmount: destCurrency ? inForeign : null,
      };
    } else {
      // Movimiento en divisa (monto único): exige monto en la moneda de la cuenta y tasa del día.
      if (entryCurrency) {
        if (parsedForeign === null || parsedForeign <= 0) {
          failCheck(`Ingresa el monto en ${entryCurrency}.`);
          return;
        }
        if (foreignCop === null) {
          failCheck(
            `No hay tasa disponible para ${entryCurrency}. Revisa tu conexión e intenta de nuevo.`,
          );
          return;
        }
      }
      const built = buildManualTransactionDraft({
        type,
        amount: entryCurrency ? (foreignCop ?? 0) : Math.round(Number(amount) || 0),
        date: fromDateInputValue(dateValue),
        // En un ingreso, un concepto que no escribió el dueño sigue al destino: "Ingreso" si entra a
        // una cuenta, "Devolución" si llega a una tarjeta.
        concept:
          (type === 'income' && !isTypedConcept(concept) ? '' : concept) ||
          fallbackConcept(
            categoryId ? spendCategories.find((c) => c.id === categoryId)?.name : undefined,
          ),
        categoryId: type === 'expense' ? categoryId : null,
        source: type === 'income' ? null : source,
        destination:
          type === 'income' || type === 'transfer' || type === 'debt_payment' ? destination : null,
        hormiga,
        note,
      });
      // Al EDITAR se conservan el mes contable original (un fijo pagado por adelantado sigue en su
      // mes) y el enlace al fijo que lo generó: sin él, el pago de un fijo pasaría a contar como
      // gasto anotado a mano y borrarlo ya no devolvería el fijo a pendiente.
      draft = existing
        ? {
            ...built,
            periodMonth: existing.periodMonth ?? null,
            fixedMonthlyId: existing.fixedMonthlyId ?? null,
          }
        : built;
      // Aumentos de presupuesto: solo en ingresos (array vacío limpia al editar a 0). Una devolución
      // a la tarjeta no los lleva: va vacío, y así también se revierten los de un ingreso editado.
      if (type === 'income') {
        draft.budgetBoosts = offersBoosts
          ? boosts
              .filter((r) => r.budgetId && r.month && Number(r.amount) > 0)
              .map((r) => ({
                budgetId: r.budgetId,
                month: r.month,
                amount: Math.round(Number(r.amount)),
              }))
          : [];
      }
      // Movimiento en divisa: guarda el monto original; el servicio aplica el delta sobre la
      // fuente de verdad de la cuenta (Account.foreignAmount). `null` limpia el campo al editar.
      draft.foreignCurrency = entryCurrency;
      draft.foreignAmount = entryCurrency ? parsedForeign : null;
      // Abono a la deuda en divisa de una tarjeta (D3): lo abonado en esa moneda va en la pata de
      // destino y baja esa deuda; `amount` son los pesos que salieron de la cuenta. Sin esto (abono en
      // pesos) los campos quedan vacíos y al editar se limpian.
      if (foreignPaymentCurrency) {
        const paid = parseDecimal(paymentForeignText);
        if (paid === null || paid <= 0) {
          failCheck(`Ingresa cuántos ${foreignPaymentCurrency} abonas (los del extracto).`);
          return;
        }
        draft.destinationForeignCurrency = foreignPaymentCurrency;
        draft.destinationForeignAmount = paid;
      }
      // Intereses y seguro: solo en un abono a un crédito y si hay. Sin ellos el campo no va (al editar,
      // el servicio lo limpia) y todo el abono es capital.
      const financeCost = Math.round(Number(financeCostText) || 0);
      if (paysLoan && financeCost > 0) draft.financeCost = financeCost;
    }

    // Un movimiento que creó Cuadrar conserva su motivo al editarlo mientras todavía le corresponda (D5);
    // si ya no (p. ej. pasó a otro tipo), lo pierde. Un movimiento nuevo no lo lleva.
    // Su concepto y sus etiquetas tampoco se editan (solo monto, fecha y nota; decisión del dueño).
    if (existing?.cuadre) {
      draft.cuadre = cuadreAfterEdit(existing.cuadre, draft);
      draft.concept = existing.concept;
      draft.tags = existing.tags;
    }

    // Para la métrica: ¿se guardó con la cuenta que se ofreció por defecto para este tipo? En un
    // ingreso la cuenta que importa es el destino; en los demás, el origen.
    const remembered = refsByType[type];
    const defaultRef = type === 'income' ? remembered?.destination : remembered?.source;
    const usedRef = type === 'income' ? draft.destination : draft.source;
    const errors = validateTransaction(draft);
    if (errors.length > 0) {
      metrics.failed(errors[0]!);
      setError(validationErrorMessage(errors[0]!));
      return;
    }
    // Cada movimiento en la moneda de su cuenta (§5.1). Al editar, un lado que conserva su cuenta y
    // su moneda no se revisa: los movimientos viejos en pesos sobre cuentas en dólares se pueden
    // corregir o borrar.
    const currencyErrors = checkAccountCurrencies(draft, accounts, existing ?? null);
    if (currencyErrors.length > 0) {
      metrics.failed(currencyErrors[0]!);
      setError(accountCurrencyErrorMessage(currencyErrors[0]!));
      return;
    }

    // Guarda sin esperar al servidor (§16.1): el movimiento queda en el dispositivo al instante y un
    // aviso lo confirma (con "Deshacer" si es nuevo). Solo falla aquí si ni siquiera se pudo aplicar.
    const ok = await run(async () => {
      if (isEdit && existing) {
        await saveEdit(uid, existing.id, draft);
      } else {
        await saveNew(uid, draft, `${draft.concept} ${formatCop(draft.amount)}`, surface);
      }
    });
    // `null` = segundo toque ignorado mientras se guardaba: no es un fallo.
    if (ok === false) metrics.failed('save_failed');
    if (ok) {
      const msAgo = dayStartMillis(todayIsoDate()) - dayStartMillis(dateValue);
      metrics.saved({
        type: draft.type,
        amountBucket: amountBucket(draft.amount),
        daysAgo: Math.round(msAgo / 86_400_000),
        hormiga: draft.tags.includes('hormiga'),
        hasConcept: isTypedConcept(concept),
        hasNote: note.trim().length > 0,
        foreignCurrency: !!draft.foreignCurrency,
        keptDefaultSource: !!defaultRef && refToValue(usedRef) === refToValue(defaultRef),
      });
      // Solo lo anotado nuevo enseña los valores por defecto (corregir un movimiento viejo no). Un
      // movimiento en divisa tampoco: lo recordado es lo que propone Anotar, que solo anota en pesos;
      // recordar una cuenta en divisa la dejaría sin medio elegido en el siguiente gasto. Un abono a
      // la deuda en dólares de una tarjeta sí se recuerda: su cuenta es en pesos y su tarjeta sirve
      // igual para un abono en pesos.
      const touchesForeign =
        !!draft.foreignCurrency ||
        (!!draft.destinationForeignCurrency && draft.type !== 'debt_payment');
      // Una devolución tampoco: la tarjeta no es a donde suelen llegar los ingresos, y Anotar (que
      // solo ofrece cuentas) quedaría sin destino elegido.
      if (!isEdit && !touchesForeign && !isRefund) {
        rememberPrefs(type, { source: draft.source, destination: draft.destination });
      }
      onDone();
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      onClickCapture={metrics.onFormEvent}
      onInputCapture={metrics.onFormEvent}
      className="flex flex-col gap-4"
    >
      {/* Selector de tipo: gasto primero (§5.4). En un ajuste o un cuadre no se ofrece (no se cambia
          de tipo). */}
      {isAdjustment || isCuadre ? (
        <span className="w-fit rounded-full bg-slate-100 px-4 py-1.5 text-sm text-slate-600">
          {cuadreReason && cuadreEntity
            ? `Cuadre · ${cuadreReasonLabel(cuadreEntity.kind, cuadreReason)}`
            : 'Ajuste por reconciliación'}
        </span>
      ) : (
        <div data-field="type" className="flex gap-2 overflow-x-auto">
          {(Object.keys(ENTRY_TYPE_LABELS) as EntryType[]).map((t) => (
            <button
              key={t}
              type="button"
              data-track="captura_tipo"
              onClick={() => changeType(t)}
              className={`rounded-full px-4 py-1.5 text-sm whitespace-nowrap ${
                type === t ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600'
              }`}
            >
              {ENTRY_TYPE_LABELS[t]}
            </button>
          ))}
        </div>
      )}

      {/* Monto único: se oculta en transferencias cross-moneda (que capturan los dos montos por
          lado más abajo). Si la cuenta es en divisa, se captura en ESA moneda (COP = reflejo). */}
      {!crossCurrency && (
        <>
          <label data-field="amount" className="flex flex-col gap-1">
            <span className="text-xs text-slate-400">
              {foreignPaymentCurrency
                ? 'Pesos que salen de la cuenta (COP)'
                : `Monto (${entryCurrency ?? 'COP'})`}
            </span>
            {entryCurrency ? (
              <DecimalInput
                autoFocus
                placeholder="0"
                value={foreignText}
                onChange={setForeignText}
                className="rounded-xl border border-slate-300 px-4 py-3 text-2xl font-semibold outline-none focus:border-slate-500"
              />
            ) : (
              <MoneyInput
                autoFocus
                placeholder="0"
                value={amount}
                onChange={setAmount}
                disabled={foreignAdjustment}
                className="rounded-xl border border-slate-300 px-4 py-3 text-2xl font-semibold outline-none focus:border-slate-500 disabled:bg-slate-100 disabled:text-slate-500"
              />
            )}
          </label>
          {foreignAdjustment && existing && (
            <p className="-mt-2 text-xs text-slate-400">
              Este ajuste es en divisa ({formatForeignAmount(existing.foreignAmount ?? 0)}{' '}
              {existing.foreignCurrency}): su monto no se edita aquí; cuadra la cuenta otra vez.
            </p>
          )}
          {entryCurrency &&
            (foreignCop !== null ? (
              <p className="-mt-2 text-xs text-slate-400">
                ≈ {formatCop(foreignCop)} con la tasa del día
              </p>
            ) : entryRate === null ? (
              <p className="-mt-2 text-xs text-amber-600">
                Sin tasa del día para {entryCurrency}: revisa tu conexión para registrar el
                movimiento.
              </p>
            ) : null)}
        </>
      )}

      {/* Categoría: solo en gasto, justo después del monto (§5.4). Un costo del banco de un cuadre la
          tiene fija (es de sistema). */}
      {type === 'expense' && cuadreReason === 'bank_cost' && (
        <p className="text-sm text-slate-500">Categoría: Costos del banco</p>
      )}
      {type === 'expense' && cuadreReason !== 'bank_cost' && (
        <div data-field="category" className="flex flex-col gap-1">
          <span className="text-xs text-slate-400">Categoría</span>
          <div className="grid grid-cols-4 gap-2">
            {spendCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                data-track="captura_categoria"
                onClick={() => setCategoryId(cat.id)}
                className={`flex flex-col items-center gap-0.5 rounded-lg border px-1 py-1.5 text-[10px] ${
                  categoryId === cat.id ? 'border-slate-800 bg-slate-50' : 'border-slate-200'
                }`}
              >
                <span className="text-sm">{cat.icon}</span>
                <span className="text-center leading-tight text-slate-600">{cat.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Un cuadre no cambia de cuenta: se muestra cuál, sin selector. */}
      {isCuadre && (
        <p className="text-sm text-slate-500">
          {type === 'income' ? 'Entra a' : 'Sale de'}:{' '}
          <span className="font-medium text-slate-700">{entityName(cuadreEntity)}</span>
        </p>
      )}

      {/* Origen (de dónde sale): expense/transfer/debt_payment. */}
      {type !== 'income' && !isCuadre && (
        <div data-field="source" className="contents">
          <SelectField
            label={
              isAdjustment
                ? 'Cuenta / medio del ajuste'
                : type === 'transfer'
                  ? 'Desde'
                  : 'Medio de pago'
            }
            value={refToValue(source)}
            onChange={(v) => handleSourceChange(v)}
            options={sourceOptions}
            placeholder="Selecciona…"
          />
        </div>
      )}
      {type === 'debt_payment' && activeAccounts.some((a) => a.foreignCurrency) && (
        <p className="-mt-2 text-xs text-slate-400">
          Las cuentas en otra moneda no aparecen: los abonos salen de una cuenta en pesos.
        </p>
      )}

      {/* Gasto con TARJETA: elegir la moneda de ESTE gasto (COP o cualquier divisa; las compras
          internacionales pueden ser en USD, EUR…). El Monto de arriba se captura en la moneda elegida. */}
      {isCardExpense && !isCuadre && (
        <SelectField
          label="Moneda del gasto"
          value={expenseCurrency}
          onChange={setExpenseCurrency}
          options={expenseCurrencyOptions}
          placeholder="COP (pesos)"
        />
      )}

      {/* Destino: income (cuenta, o tarjeta si es una devolución), transfer (cuenta), debt_payment
          (tarjeta o crédito). */}
      {type === 'income' && !isCuadre && (
        <SelectField
          label="Entra a"
          value={refToValue(destination)}
          onChange={(v) => setDestination(valueToRef(v))}
          options={incomeDestinationOptions}
          placeholder="Selecciona cuenta…"
        />
      )}
      {isRefund && (
        <p className="-mt-2 text-xs text-slate-400">
          Devolución o cashback: baja la deuda de la tarjeta. No cuenta en los ingresos del mes.
        </p>
      )}
      {/* Aumentar presupuestos con parte del ingreso (§5.9): ligado al ingreso (se revierte al
          borrarlo). Cada fila sube el tope del presupuesto en el mes elegido. */}
      {offersBoosts && activeBudgets.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl bg-slate-50 p-3">
          <span className="text-xs font-medium text-slate-600">Aumentar presupuestos (opcional)</span>
          {boosts.map((row, i) => (
            <div key={i} className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-2">
              <select
                value={row.budgetId}
                onChange={(e) => updateBoost(i, { budgetId: e.target.value })}
                aria-label="Presupuesto a aumentar"
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-700 outline-none focus:border-slate-500"
              >
                <option value="">Presupuesto…</option>
                {activeBudgets.map((b) => (
                  <option key={b.id} value={b.id}>
                    {categoryName(b.categoryId)}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-2">
                <MoneyInput
                  placeholder="Monto"
                  value={row.amount}
                  onChange={(v) => updateBoost(i, { amount: v })}
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-slate-500"
                />
                <input
                  type="month"
                  value={row.month}
                  onChange={(e) => updateBoost(i, { month: e.target.value })}
                  aria-label="Mes del presupuesto"
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm text-slate-700 outline-none focus:border-slate-500"
                />
                <button
                  type="button"
                  onClick={() => removeBoost(i)}
                  aria-label="Quitar"
                  className="shrink-0 px-1 text-slate-400"
                >
                  ✕
                </button>
              </div>
            </div>
          ))}
          <button
            type="button"
            onClick={addBoost}
            className="self-start text-xs font-medium text-slate-600 underline"
          >
            + Agregar presupuesto
          </button>
          {boostsExceedIncome && (
            <p className="text-xs font-medium text-red-600">
              Los aumentos suman {formatCop(boostsTotal)} y superan el ingreso (
              {formatCop(incomeAmount)}). Reduce los montos.
            </p>
          )}
        </div>
      )}

      {type === 'transfer' && (
        <>
          <SelectField
            label="Hacia"
            value={refToValue(destination)}
            onChange={(v) => setDestination(valueToRef(v))}
            // Cualquier cuenta distinta del origen. Si es de otra moneda, se activa el modo
            // cross-moneda (dos montos manuales por lado).
            options={activeAccounts
              .filter((a) => !(source?.kind === 'account' && source.id === a.id))
              .map((a) => ({
                value: refToValue({ kind: 'account', id: a.id }),
                label: a.name,
              }))}
            placeholder="Selecciona cuenta…"
          />
          {crossCurrency ? (
            <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs text-slate-500">
                Cuentas en distinta moneda: ingresa manualmente cuánto sale y cuánto entra (la tasa
                la define tu operación, no la del día).
              </p>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-400">
                  Sale de {sourceAccount?.name ?? 'origen'} ({sourceCurrency ?? 'COP'})
                </span>
                {sourceCurrency ? (
                  <DecimalInput
                    placeholder="0"
                    value={outText}
                    onChange={setOutText}
                    className="rounded-xl border border-slate-300 px-3 py-2.5 text-lg font-semibold outline-none focus:border-slate-500"
                  />
                ) : (
                  <MoneyInput
                    placeholder="0"
                    value={outText}
                    onChange={setOutText}
                    className="rounded-xl border border-slate-300 px-3 py-2.5 text-lg font-semibold outline-none focus:border-slate-500"
                  />
                )}
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-400">
                  Entra a {destAccount?.name ?? 'destino'} ({destCurrency ?? 'COP'})
                </span>
                {destCurrency ? (
                  <DecimalInput
                    placeholder="0"
                    value={inText}
                    onChange={setInText}
                    className="rounded-xl border border-slate-300 px-3 py-2.5 text-lg font-semibold outline-none focus:border-slate-500"
                  />
                ) : (
                  <MoneyInput
                    placeholder="0"
                    value={inText}
                    onChange={setInText}
                    className="rounded-xl border border-slate-300 px-3 py-2.5 text-lg font-semibold outline-none focus:border-slate-500"
                  />
                )}
              </label>
              {impliedRateLabel && <p className="text-xs text-slate-400">{impliedRateLabel}</p>}
            </div>
          ) : (
            entryCurrency && (
              <p className="-mt-2 text-xs text-slate-400">
                Entre cuentas en {entryCurrency}. Para cambiar de moneda (p.ej. {entryCurrency}→COP),
                elige como destino una cuenta en otra moneda.
              </p>
            )
          )}
        </>
      )}
      {type === 'debt_payment' && (
        <SelectField
          label="Abonar a"
          value={refToValue(destination)}
          onChange={handleDebtTargetChange}
          options={[
            ...activeCards.map((c) => ({
              value: refToValue({ kind: 'card', id: c.id }),
              label: `${c.name} (TC)`,
            })),
            ...activeLoans.map((l) => ({
              value: refToValue({ kind: 'loan', id: l.id }),
              label: `${l.name} (crédito)`,
            })),
          ]}
          placeholder="Selecciona tarjeta o crédito…"
        />
      )}
      {paymentCurrencies.length > 0 && (
        <CardDebtPaymentFields
          currencies={paymentCurrencies}
          currency={foreignPaymentCurrency ?? ''}
          onCurrencyChange={setPaymentCurrency}
          foreignText={paymentForeignText}
          onForeignTextChange={setPaymentForeignText}
          pesosAmount={Math.round(Number(amount) || 0)}
        />
      )}
      {paysLoan && (
        <LoanCostField
          value={financeCostText}
          onChange={setFinanceCostText}
          amount={Math.round(Number(amount) || 0)}
        />
      )}

      {type === 'expense' && !isCuadre && (
        <label data-field="hormiga" className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={hormiga} onChange={(e) => setHormiga(e.target.checked)} />
          Marcar como antojo 🐜
        </label>
      )}

      {!isCuadre && (
        <input
          data-field="concept"
          placeholder="Concepto (opcional)"
          value={concept}
          onChange={(e) => setConcept(e.target.value)}
          className="rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-slate-500"
        />
      )}
      <input
        data-field="date"
        type="date"
        value={dateValue}
        onChange={(e) => setDateValue(e.target.value)}
        className="rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-slate-500"
      />
      <input
        data-field="note"
        placeholder="Nota (opcional)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        className="rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-slate-500"
      />

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      <button
        data-track="captura_guardar"
        type="submit"
        disabled={busy || boostsExceedIncome || !currenciesLoaded}
        className="rounded-xl bg-slate-800 py-3 font-medium text-white disabled:opacity-50"
      >
        {isEdit ? 'Guardar cambios' : 'Guardar'}
      </button>
    </form>
  );
}

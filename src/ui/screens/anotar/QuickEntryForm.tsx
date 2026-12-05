import {
  useEffect,
  useImperativeHandle,
  useReducer,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { SegmentedTabs } from '../../components/SegmentedTabs';
import { MoneyInput } from '../../components/MoneyInput';
import { useCaptureMetrics } from '../../hooks/useCaptureMetrics';
import { useEntryPrefsStore } from '../../../store/entryPrefsStore';
import { track } from '../../../data/usageTracker';
import {
  conceptSuggestions,
  findConcept,
  type ConceptMemoryEntry,
} from '../../../domain/conceptMemory';
import { entryRefChoices } from '../../../domain/entryRefOptions';
import {
  buildQuickEntryInput,
  effectiveAntojo,
  fillFromMemory,
  initialQuickEntry,
  quickEntryBlocker,
  quickEntryReducer,
  withUsableRefs,
  type QuickEntryAction,
  type QuickEntryType,
} from '../../../domain/quickEntry';
import { buildManualTransactionDraft, ENTRY_TYPE_LABELS } from '../../../domain/transactionDraft';
import { validateTransaction, validationErrorMessage } from '../../../domain/validation';
import { amountBucket } from '../../../domain/usage';
import { HORMIGA_TAG, type EntityRef } from '../../../domain/types';
import { daysAgoDateInput, fromDateInputValue } from '../../../lib/date';
import { formatCop } from '../../../lib/currency';
import { describeError } from '../../../lib/firebaseError';
import { refToValue } from '../../../lib/entityRef';
import { FrequentChips } from './FrequentChips';
import { ConceptSuggestions } from './ConceptSuggestions';
import { CategoryPicker } from './CategoryPicker';
import { RefSelectChip } from './RefSelectChip';
import { DateOffsetChips } from './DateOffsetChips';
import { AntojoChip } from './AntojoChip';
import { quickEntryHint } from './quickEntryHint';
import type { QuickEntryFormProps } from './QuickEntryFormProps';

const TYPE_TABS = (['expense', 'income', 'transfer', 'debt_payment'] as const).map((value) => ({
  value,
  label: value === 'transfer' ? 'Transferir' : ENTRY_TYPE_LABELS[value],
}));

// Formulario corto de la pantalla Anotar (CLAUDE.md §16.1; maqueta: `anotar()` y `refreshForm()`).
// Monto → concepto (con memoria) → categoría → fecha/medio/antojo → Guardar. Guardar no navega:
// confirma con un aviso que trae "Deshacer" y deja el formulario listo para el siguiente. Lo que no
// cabe aquí (divisa, nota, otra fecha, aumentos de presupuesto) va por "Más opciones".
export function QuickEntryForm({
  categories,
  lists,
  memory,
  frequents,
  antojoCap,
  onSave,
  onMoreOptions,
  ref,
}: QuickEntryFormProps) {
  const refsByType = useEntryPrefsStore((s) => s.refsByType);
  const remember = useEntryPrefsStore((s) => s.remember);
  const [state, dispatchState] = useReducer(
    quickEntryReducer,
    refsByType.expense ?? null,
    initialQuickEntry,
  );
  const [error, setError] = useState<string | null>(null);
  // Cualquier cambio del dueño borra el error anterior: ya no aplica y taparía la ayuda real.
  function dispatch(action: QuickEntryAction) {
    setError(null);
    dispatchState(action);
  }
  // Registro de uso: con el formulario siempre a la vista, cada captura empieza en el primer toque.
  const metrics = useCaptureMetrics('new', { surface: 'anotar' });
  const [pick, setPick] = useState<'frequent' | 'suggestion' | 'none'>('none');
  // Guardar es casi instantáneo, pero un doble toque no debe anotar dos veces.
  const saving = useRef(false);
  const amountRef = useRef<HTMLInputElement>(null);
  // Tras tocar un frecuente o guardar, el monto queda enfocado (y seleccionado, para corregirlo).
  const [focusTick, setFocusTick] = useState(0);
  useEffect(() => {
    if (focusTick === 0) return;
    amountRef.current?.focus();
    amountRef.current?.select();
  }, [focusTick]);
  // El aviso "Ayer no anotaste nada" pasa a anotar lo de ayer: fecha en "Ayer" y foco en el monto.
  // Solo usa funciones estables de React, así que el objeto se crea una vez.
  useImperativeHandle(
    ref,
    () => ({
      startCatchUp() {
        setError(null);
        dispatchState({ kind: 'daysAgo', daysAgo: 1 });
        setFocusTick((tick) => tick + 1);
      },
    }),
    [],
  );

  const isExpense = state.type === 'expense';
  // Los medios recordados pueden estar archivados o ser en divisa: esos cuentan como sin elegir.
  const usable = withUsableRefs(state, lists);
  const choices = entryRefChoices(state.type, lists);
  const categoryIds = categories.map((category) => category.id);
  const known = isExpense ? findConcept(memory, state.concept) : null;
  const suggestions = isExpense && !known ? conceptSuggestions(memory, state.concept) : [];
  const antojo = effectiveAntojo(state, known?.hormiga ?? null, antojoCap);
  const blocker = quickEntryBlocker(usable);
  const hint = error ?? quickEntryHint(usable, blocker);

  const iconOf = (id: string) => categories.find((c) => c.id === id)?.icon ?? '🏷️';
  const categoryNameOf = (id: string) => categories.find((c) => c.id === id)?.name ?? 'Categoría';
  const refLabelOf = (ref: EntityRef | null) =>
    lists.expenseSources.find((option) => refToValue(option.ref) === refToValue(ref))?.label ??
    null;

  function changeType(type: QuickEntryType) {
    dispatch({ kind: 'type', type, refs: refsByType[type] ?? null });
  }

  function changeConcept(concept: string) {
    const entry = isExpense ? findConcept(memory, concept) : null;
    const remembered = entry ? fillFromMemory(entry, categoryIds, lists.expenseSources) : null;
    dispatch({ kind: 'concept', concept, remembered });
  }

  function pickEntry(entry: ConceptMemoryEntry, from: 'frequent' | 'suggestion') {
    dispatch({ kind: 'pick', fill: fillFromMemory(entry, categoryIds, lists.expenseSources) });
    setPick(from);
    track('capture_pick', { from });
    setFocusTick((tick) => tick + 1);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving.current || blocker) return;
    setError(null);
    const input = buildQuickEntryInput(usable, {
      date: fromDateInputValue(daysAgoDateInput(state.daysAgo)),
      categoryName: usable.categoryId ? categoryNameOf(usable.categoryId) : undefined,
      antojo,
    });
    const draft = buildManualTransactionDraft(input);
    const errors = validateTransaction(draft);
    if (errors.length > 0) {
      metrics.failed(errors[0]!);
      setError(validationErrorMessage(errors[0]!));
      return;
    }

    // Para la métrica: ¿se guardó con el medio que se ofrecía para este tipo? (en un ingreso, el destino).
    const remembered = refsByType[state.type];
    const offered = state.type === 'income' ? remembered?.destination : remembered?.source;
    const used = state.type === 'income' ? draft.destination : draft.source;

    saving.current = true;
    try {
      await onSave(draft, `${draft.concept} ${formatCop(draft.amount)}`);
    } catch (err) {
      metrics.failed('save_failed');
      setError(describeError(err));
      return;
    } finally {
      saving.current = false;
    }

    metrics.saved({
      type: draft.type,
      amountBucket: amountBucket(draft.amount),
      daysAgo: state.daysAgo,
      hormiga: draft.tags.includes(HORMIGA_TAG),
      hasConcept: state.concept.trim() !== '',
      hasNote: false,
      foreignCurrency: false,
      keptDefaultSource: !!offered && refToValue(used) === refToValue(offered),
      pick,
      // Solo la memoria del concepto pone la categoría sin que el dueño la toque.
      autoCategory: isExpense && !state.categoryTouched,
    });
    remember(state.type, { source: draft.source, destination: draft.destination });
    dispatch({ kind: 'saved' });
    setPick('none');
    setFocusTick((tick) => tick + 1);
  }

  function moreOptions() {
    // El dueño sigue anotando en el formulario completo: no es una captura abandonada.
    metrics.handedOff();
    onMoreOptions({
      type: state.type,
      amount: state.amount,
      concept: state.concept,
      categoryId: isExpense ? usable.categoryId : null,
      source: usable.source,
      destination: usable.destination,
      date: daysAgoDateInput(state.daysAgo),
      hormiga: antojo,
    });
  }

  const isTwoSided = state.type === 'transfer' || state.type === 'debt_payment';
  return (
    <form
      onSubmit={save}
      onClickCapture={metrics.onFormEvent}
      onInputCapture={metrics.onFormEvent}
      className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm"
    >
      <div data-field="type">
        <SegmentedTabs tabs={TYPE_TABS} value={state.type} onChange={changeType} />
      </div>

      {isExpense && (
        <FrequentChips items={frequents} iconOf={iconOf} onPick={(e) => pickEntry(e, 'frequent')} />
      )}

      <label
        data-field="amount"
        className="flex items-baseline gap-1 border-b border-slate-200 py-1"
      >
        <span className="text-2xl font-semibold text-slate-400">$</span>
        <MoneyInput
          ref={amountRef}
          aria-label="Monto"
          placeholder="0"
          autoComplete="off"
          value={state.amount}
          onChange={(amount) => dispatch({ kind: 'amount', amount })}
          className="w-full min-w-0 bg-transparent text-3xl font-semibold text-slate-800 outline-none"
        />
      </label>

      <input
        data-field="concept"
        aria-label="Concepto"
        placeholder="¿Qué fue? Ej: Café"
        autoComplete="off"
        value={state.concept}
        onChange={(e) => changeConcept(e.target.value)}
        className="rounded-xl border border-slate-200 px-3 py-2.5 text-base outline-none focus:border-slate-400"
      />

      <ConceptSuggestions
        items={suggestions}
        iconOf={iconOf}
        categoryNameOf={categoryNameOf}
        refLabelOf={refLabelOf}
        onPick={(e) => pickEntry(e, 'suggestion')}
      />

      {isExpense && (
        <CategoryPicker
          categories={categories}
          value={state.categoryId}
          onChange={(categoryId) => dispatch({ kind: 'category', categoryId })}
        />
      )}

      {isTwoSided && choices.source && choices.destination && (
        <div className="flex items-center gap-2">
          <RefSelectChip
            label="Sale de"
            field="source"
            value={usable.source}
            options={choices.source}
            onChange={(ref) => dispatch({ kind: 'source', ref })}
          />
          <span className="text-slate-400">→</span>
          <RefSelectChip
            label={state.type === 'transfer' ? 'Llega a' : 'Abona a'}
            field="destination"
            value={usable.destination}
            options={choices.destination}
            onChange={(ref) => dispatch({ kind: 'destination', ref })}
          />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <DateOffsetChips
          value={state.daysAgo}
          onChange={(daysAgo) => dispatch({ kind: 'daysAgo', daysAgo })}
        />
        {isExpense && (
          <AntojoChip
            active={antojo}
            suggested={antojo && state.antojoChoice === null}
            onToggle={(value) => dispatch({ kind: 'antojo', value })}
          />
        )}
      </div>

      {isExpense && choices.source && (
        <RefSelectChip
          label="Medio de pago"
          field="source"
          value={usable.source}
          options={choices.source}
          onChange={(ref) => dispatch({ kind: 'source', ref })}
        />
      )}
      {state.type === 'income' && choices.destination && (
        <RefSelectChip
          label="Llega a"
          field="destination"
          value={usable.destination}
          options={choices.destination}
          onChange={(ref) => dispatch({ kind: 'destination', ref })}
        />
      )}

      <button
        type="submit"
        data-track="anotar_guardar"
        disabled={blocker !== null}
        className="rounded-xl bg-slate-800 py-3 font-medium text-white disabled:opacity-40"
      >
        Guardar
      </button>
      <p
        role={error ? 'alert' : undefined}
        className={`min-h-4 text-center text-xs ${error ? 'text-red-600' : 'text-slate-400'}`}
      >
        {hint}
      </p>
      <button
        type="button"
        data-track="anotar_mas_opciones"
        onClick={moreOptions}
        className="self-center text-sm text-slate-500 underline"
      >
        Más opciones (nota, otra fecha, divisa…)
      </button>
    </form>
  );
}

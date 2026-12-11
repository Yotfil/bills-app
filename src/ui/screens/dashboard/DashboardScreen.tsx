import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useUserCollection } from '../../hooks/useUserCollection';
import { useFixedMonthly } from '../../hooks/useFixedMonthly';
import { subscribeAccounts } from '../../../data/accountRepository';
import { subscribeCards } from '../../../data/cardRepository';
import { subscribeLoans } from '../../../data/loanRepository';
import { subscribeCategories } from '../../../data/categoryRepository';
import { subscribeTransactions } from '../../../data/transactionRepository';
import { subscribeBudgets } from '../../../data/budgetRepository';
import { subscribeAllocatedFixeds } from '../../../data/fixedMonthlyRepository';
import { disponibleReal } from '../../../domain/derived';
import { accountBalanceCop } from '../../../domain/foreignBalance';
import { useUsdRateTable } from '../../hooks/useUsdRateTable';
import { fixedTotals } from '../../../domain/fixed';
import {
  bankCostsCategoryIds,
  budgetStatus,
  spendByCategory,
  spendExcludedCategoryIds,
  totalBankCosts,
} from '../../../domain/reports';
import {
  exceededChecklistBudgets,
  nearLimitChecklistBudgets,
} from '../../../domain/checklistBudgets';
import { monthlySummary } from '../../../domain/summary';
import { addMonths, currentMonthKey, monthKey, transactionPeriodMonth } from '../../../lib/date';
import { NEAR_LIMIT_RATIO } from '../../../lib/progress';
import { MonthSelector } from '../../components/MonthSelector';
import { HeroBalance } from './HeroBalance';
import { ExceededBudgetsAlert } from './ExceededBudgetsAlert';
import { NearLimitBudgetsAlert } from './NearLimitBudgetsAlert';
import { HormigaCard } from './HormigaCard';
import { MonthSummaryCard } from './MonthSummaryCard';
import { FixedProgressCard } from './FixedProgressCard';
import { CategoryDonut } from './CategoryDonut';
import { BankCostsLine } from './BankCostsLine';
import { UnexplainedLine } from './UnexplainedLine';
import { unexplainedInMonth } from '../../../domain/unexplained';
import { ExchangeRateNote } from './ExchangeRateNote';
import type {
  Account,
  Budget,
  Category,
  CreditCard,
  FixedObligationMonthly,
  Loan,
  Transaction,
} from '../../../domain/types';

// Lista vacía estable: lo que ven el resumen y la dona mientras cargan las categorías.
const NO_TRANSACTIONS: Transaction[] = [];

// Dashboard / Inicio (CLAUDE.md §8.1). Debe entenderse en < 5 segundos: número-héroe,
// resumen del mes, fijos y dona por categoría, con selector de periodo (mes actual).
export function DashboardScreen() {
  const navigate = useNavigate();
  const { items: accounts, loading: accountsLoading } = useUserCollection<Account>(subscribeAccounts);
  const { items: cards, loading: cardsLoading } = useUserCollection<CreditCard>(subscribeCards);
  const { items: loans, loading: loansLoading } = useUserCollection<Loan>(subscribeLoans);
  const { items: transactions } = useUserCollection<Transaction>(subscribeTransactions);
  const { items: categories, loading: categoriesLoading } =
    useUserCollection<Category>(subscribeCategories);
  const { items: budgets } = useUserCollection<Budget>(subscribeBudgets);
  const [month, setMonth] = useState(currentMonthKey());

  const activeAccounts = accounts.filter((a) => !a.archived);

  // El acceso al onboarding solo aparece cuando NO hay NADA registrado todavía (ni cuentas, ni
  // tarjetas, ni créditos). En cuanto se registra algo, desaparece del Inicio (vive siempre en
  // Más). Se espera a que las tres colecciones carguen para no parpadear en el primer render.
  const nothingRegistered =
    !accountsLoading &&
    !cardsLoading &&
    !loansLoading &&
    accounts.length === 0 &&
    cards.length === 0 &&
    loans.length === 0;
  // El número-héroe (disponible real) es un número de "hoy", no del periodo del selector. Su
  // reservado = TODO lo destinado y no pagado, de cualquier mes (§5.1, §5.2): así destinar un mes
  // futuro baja ya el disponible (el dinero está apartado aunque el fijo se pague después).
  const { items: allocatedFixeds } =
    useUserCollection<FixedObligationMonthly>(subscribeAllocatedFixeds);
  // Cuentas en divisa: su COP es la conversión en vivo con la tasa del día (decisión 2026-07-09).
  const { table } = useUsdRateTable();
  const available = disponibleReal(activeAccounts, allocatedFixeds, table);
  // Saldo total: TODO lo que hay, incluido lo de Ahorros (a diferencia del disponible real).
  const totalBalance = activeAccounts.reduce((sum, a) => sum + accountBalanceCop(a, table), 0);
  // Los fijos del Inicio (progreso y alertas) SÍ siguen el mes del selector: cada mes tiene su
  // propia instancia de fijos. Si el mes no tiene fijos generados (sin plantilla aplicada aún), la
  // tarjeta de progreso se oculta (no se muestra nada del feature para ese mes).
  const { items: selectedFixeds } = useFixedMonthly(month);
  const ft = fixedTotals(selectedFixeds);

  // Caja del mes (resumen y dona): por FECHA real del movimiento (cuándo entró/salió la plata).
  const monthTxns = useMemo(
    () => transactions.filter((t) => monthKey(t.date) === month),
    [transactions, month],
  );
  // Presupuestos del mes: por MES CONTABLE (periodMonth), así un fijo pagado por adelantado consume
  // el presupuesto de su mes, no el de la fecha de pago (§5.9). Distinto del de caja a propósito.
  const budgetMonthTxns = useMemo(
    () => transactions.filter((t) => transactionPeriodMonth(t) === month),
    [transactions, month],
  );
  // Los costos del banco quedan fuera de "Gastos" y de la dona (D6). Hasta que cargan las categorías no se
  // sabe cuáles son: el resumen y la dona esperan (como esperan a los movimientos), para no contarlos un
  // instante como gasto.
  const excluded = useMemo(() => spendExcludedCategoryIds(categories), [categories]);
  const reportTxns = categoriesLoading ? NO_TRANSACTIONS : monthTxns;
  const summary = useMemo(() => monthlySummary(reportTxns, excluded), [reportTxns, excluded]);
  // Lo que no cuenta en "Gastos" pero sí salió: costos del banco e intereses de las cuotas (D6, D13).
  const bankCosts = useMemo(
    () => totalBankCosts(reportTxns, bankCostsCategoryIds(categories)),
    [reportTxns, categories],
  );
  // Lo sin explicar del mes del selector (D7): cuadres con "No sé", por la fecha del cuadre.
  const unexplained = useMemo(
    () => unexplainedInMonth(transactions, month, (t) => monthKey(t.date)).total,
    [transactions, month],
  );

  const categoryById = useMemo(() => {
    const map = new Map<string, Category>();
    categories.forEach((c) => map.set(c.id, c));
    return map;
  }, [categories]);

  const consumedOf = (categoryId: string) => budgetStatus(budgetMonthTxns, categoryId, 0).consumed;

  // Topes excedidos del mes del selector: presupuestos de checklist cuyo gasto superó el tope (§5.9).
  // Alimenta la alerta del Inicio, que solo aparece si la lista no está vacía.
  const exceededItems = useMemo(
    () =>
      exceededChecklistBudgets(budgets, month, consumedOf).map((e) => ({
        id: e.budget.id,
        categoryName: categoryById.get(e.budget.categoryId)?.name ?? 'Categoría',
        overspend: e.overspend,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [budgets, month, budgetMonthTxns, categoryById],
  );
  // Topes muy cerca de excederse (sin pasarse aún): alerta preventiva (naranja).
  const nearLimitItems = useMemo(
    () =>
      nearLimitChecklistBudgets(budgets, month, consumedOf, NEAR_LIMIT_RATIO).map((n) => ({
        id: n.budget.id,
        categoryName: categoryById.get(n.budget.categoryId)?.name ?? 'Categoría',
        remaining: n.remaining,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [budgets, month, budgetMonthTxns, categoryById],
  );

  const slices = useMemo(() => {
    const byCat = spendByCategory(reportTxns, excluded);
    return Object.entries(byCat)
      .map(([id, value]) => {
        const cat = categoryById.get(id);
        return { id, name: cat?.name ?? 'Otros', value, color: cat?.color ?? '#94a3b8' };
      })
      .sort((a, b) => b.value - a.value);
  }, [reportTxns, categoryById, excluded]);

  // Estado vacío (§7): mientras no haya NADA registrado, el Inicio se enfoca en una sola acción
  // —configurar los datos— y oculta el resto del dashboard (resumen, fijos, dona…), que aún no
  // tendría nada que mostrar. El acceso sigue siempre disponible desde Más.
  if (nothingRegistered) {
    return (
      <div className="mx-auto flex max-w-md flex-col gap-3 p-4 pb-24">
        <MonthSelector
          month={month}
          onPrev={() => setMonth(addMonths(month, -1))}
          onNext={() => setMonth(addMonths(month, 1))}
        />
        <HeroBalance amount={available} total={totalBalance} />
        <p className="px-4 pt-2 text-center text-sm text-slate-400">
          Aún no tienes nada registrado. Empieza configurando tus cuentas, tarjetas y créditos.
        </p>
        <Link
          to="/onboarding"
          className="rounded-2xl border border-dashed border-slate-600 bg-slate-800 p-3.5 text-center text-sm font-medium text-white"
        >
          ⚙️ Configurar mis datos · volver a los 5 pasos
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-md flex-col gap-3 p-4 pb-24">
      <MonthSelector
        month={month}
        onPrev={() => setMonth(addMonths(month, -1))}
        onNext={() => setMonth(addMonths(month, 1))}
      />

      <HeroBalance amount={available} total={totalBalance} />

      {/* Alertas de topes: excedidos (rojo) y cerca de excederse (naranja). Arriba para máxima
          visibilidad; cada una solo aparece si tiene ítems. */}
      <ExceededBudgetsAlert items={exceededItems} />
      <NearLimitBudgetsAlert items={nearLimitItems} />
      <HormigaCard month={month} />

      <MonthSummaryCard summary={summary} />
      <BankCostsLine amount={bankCosts} />
      <UnexplainedLine
        amount={unexplained}
        onOpen={month === currentMonthKey() ? () => navigate('/mas/cuentas') : undefined}
      />
      {/* La tarjeta de fijos solo se muestra si el mes tiene fijos generados; en el mes en curso se
          conserva aunque esté vacío para ofrecer el acceso a configurarlos (§7). */}
      {(selectedFixeds.length > 0 || month === currentMonthKey()) && (
        <FixedProgressCard
          paid={ft.counts.paid}
          allocated={ft.counts.allocated}
          pending={ft.counts.pending}
          total={ft.counts.total}
        />
      )}
      <CategoryDonut
        slices={slices}
        total={summary.expense}
        onSelect={(categoryId) => navigate(`/registro?cat=${categoryId}`)}
      />

      <Link to="/registro" className="py-2 text-center text-sm text-slate-500 underline">
        Ver todo el registro
      </Link>

      {/* Tasa del dólar (USD→COP): referencia discreta, informativa (§5.11). */}
      <ExchangeRateNote />
    </div>
  );
}

import { useState } from 'react';
import { formatCop } from '../../../lib/currency';
import { formatMonthName } from '../../../lib/date';
import { EyeToggle } from '../../components/EyeToggle';
import type { HeroBalanceProps } from './HeroBalanceProps';

const HIDDEN = '••••••';

// NÚMERO-HÉROE (CLAUDE.md §4, §8.1): lo más importante de la pantalla. Disponible real = Σ saldos de las
// cuentas de uso en pesos − fijos del mes sin pagar que salen de ellas (Etapa 3, D16 y D17), con la línea
// que dice de dónde sale. Debajo, el Saldo total (TODO, incl. Ahorros). Ambos saldos se pueden ocultar
// tras un ojo por privacidad (el disponible se ve por defecto; el total, oculto).
// Calma, no culpa (D31): un disponible negativo va en el color de siempre, con cuánto falta para cubrir
// los fijos del mes.
export function HeroBalance({ disponible, total, missingFixedsMonth, loading }: HeroBalanceProps) {
  const [showAmount, setShowAmount] = useState(true);
  const [showTotal, setShowTotal] = useState(false);
  // Ocultar el disponible oculta también los montos de la línea de abajo: dirían cuánto es.
  const money = (amount: number) => (showAmount ? formatCop(amount) : HIDDEN);

  return (
    <section className="rounded-2xl bg-white p-5 text-center shadow-sm">
      <p className="text-xs tracking-wide text-slate-400 uppercase">Disponible real</p>
      <div className="mt-1 flex items-center justify-center gap-2">
        <p className="text-4xl font-bold text-slate-800">{money(disponible.total)}</p>
        <EyeToggle
          shown={showAmount}
          onToggle={() => setShowAmount((v) => !v)}
          label="disponible real"
          iconClassName="h-5 w-5"
        />
      </div>
      {/* Sin los fijos del mes generados el disponible no descuenta nada: se dice en vez del desglose.
          Mientras cargan los datos, la línea espera: diría "$0" o un aviso que aún no aplica. */}
      <p className="mt-1 min-h-4 text-xs text-slate-400">
        {loading
          ? ''
          : missingFixedsMonth
            ? `Aún no se generan los fijos de ${formatMonthName(missingFixedsMonth)}`
            : `En cuentas ${money(disponible.inAccounts)} − fijos del mes sin pagar ${money(disponible.committed)}`}
      </p>
      {!loading && showAmount && disponible.shortfall > 0 && (
        <p className="mt-1 text-xs font-medium text-slate-600">
          Te faltan {formatCop(disponible.shortfall)} para cubrir los fijos del mes
        </p>
      )}

      <div className="mt-2 flex items-center justify-center gap-2 text-xs text-slate-400">
        <span>
          Saldo total:{' '}
          <span className="font-medium text-slate-500">
            {showTotal ? formatCop(total) : '••••••••'}
          </span>
        </span>
        <EyeToggle shown={showTotal} onToggle={() => setShowTotal((v) => !v)} label="saldo total" />
      </div>
    </section>
  );
}

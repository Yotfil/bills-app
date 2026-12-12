import { formatCop } from '../../../lib/currency';
import { MesFixedRow } from './MesFixedRow';
import type { MesFixedGroupProps } from './MesFixedGroupProps';

// Un grupo de fijos de Mes (§8.3): "Los pagas tú (3) $…", con su lista. Sin fijos no se pinta. Plegado
// (los pagados) deja solo el encabezado.
export function MesFixedGroup({
  title,
  fixeds,
  total,
  headerAction,
  collapsed = false,
  showAutoPay = true,
  methodLabel,
  onOpen,
  children,
}: MesFixedGroupProps) {
  if (fixeds.length === 0) return null;

  return (
    <section aria-label={title} className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-sm font-semibold text-slate-600">
          {title} ({fixeds.length})
        </h2>
        <div className="flex items-baseline gap-3">
          {total !== undefined && (
            <span className="text-sm font-semibold text-slate-600">{formatCop(total)}</span>
          )}
          {headerAction}
        </div>
      </div>
      {!collapsed && (
        <ul className="divide-y divide-slate-100 rounded-2xl bg-white px-4 shadow-sm">
          {fixeds.map((fixed) => (
            <MesFixedRow
              key={fixed.id}
              fixed={fixed}
              methodLabel={methodLabel(fixed.paymentMethod)}
              showAutoPay={showAutoPay}
              onOpen={() => onOpen(fixed)}
            />
          ))}
        </ul>
      )}
      {children}
    </section>
  );
}

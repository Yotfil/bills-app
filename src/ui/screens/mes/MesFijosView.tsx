import { useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { MesSummaryCard } from './MesSummaryCard';
import { PastUnpaidNotice } from './PastUnpaidNotice';
import { MesFixedGroup } from './MesFixedGroup';
import { MesEmptyState } from './MesEmptyState';
import { FixedActionsSheet } from './FixedActionsSheet';
import { PayFixedModal } from '../fijos/PayFixedModal';
import { LinkFixedModal } from '../fijos/LinkFixedModal';
import { FixedSyncBanner } from '../fijos/FixedSyncBanner';
import { FixedSyncModal } from '../fijos/FixedSyncModal';
import { useMesFijosData } from './useMesFijosData';
import { useMesFijosActions } from './useMesFijosActions';
import { useSessionStore } from '../../../store/sessionStore';
import { formatMonthLabel } from '../../../lib/date';
import { budgetedTotal } from '../../../domain/mesFixeds';
import type { MesOutletContext } from './MesOutletContext';

// Vista Fijos de Mes (CLAUDE.md §8.3; Etapa 3, PR 3): los fijos del mes agrupados por quién los paga y
// ordenados por día. Sin búsqueda, filtros, orden, "apagar", selección ni "Vaciar mes" (D21): cada fijo
// se toca y abre una hoja con sus acciones.
export function MesFijosView() {
  const { month, setMonth } = useOutletContext<MesOutletContext>();
  const uid = useSessionStore((s) => s.user?.uid);
  const data = useMesFijosData(month);
  const actions = useMesFijosActions({ uid, month, ...data });
  // Los pagados van plegados: lo que importa a la vista es lo que falta.
  const [showPaid, setShowPaid] = useState(false);

  const { groups } = data;
  const { selected } = actions;
  const groupProps = { methodLabel: data.methodLabel, onOpen: actions.openSheet };

  return (
    <>
      <PastUnpaidNotice
        months={data.pastUnpaid}
        currentMonth={data.currentMonth}
        onOpenMonth={setMonth}
      />

      {data.loading && <p className="text-slate-400">Cargando…</p>}

      {/* Hasta que cargan los fijos configurados no se sabe si hay algo que generar. */}
      {!data.loading && !data.templatesLoading && data.fijos.length === 0 && (
        <MesEmptyState
          templateCount={data.activeTemplates.length}
          generating={actions.generating}
          onGenerate={() => void actions.handleGenerate()}
        />
      )}

      {data.fijos.length > 0 && (
        <>
          <MesSummaryCard totals={data.totals} note={data.note} />

          {/* Los fijos configurados cambiaron y este mes aún no lo refleja (§5.10). Si el dueño cerró el
              aviso, queda un acceso corto para abrirlo cuando quiera. */}
          {data.hasSyncChanges && !actions.dismissed && (
            <FixedSyncBanner
              count={data.syncCount}
              onOpen={() => actions.setSyncOpen(true)}
              onDismiss={() => actions.dismissSync(month)}
            />
          )}
          {data.hasSyncChanges && actions.dismissed && (
            <button
              data-track="fijos_sincronizar"
              type="button"
              onClick={() => actions.setSyncOpen(true)}
              className="self-end px-1 py-2 text-sm text-amber-700 underline"
            >
              Actualizar fijos del mes ({data.syncCount}{' '}
              {data.syncCount === 1 ? 'cambio' : 'cambios'})
            </button>
          )}

          {/* Incluye los que tienen día de cobro pero ya no se van a cobrar solos (pago deshecho, mes
              pasado): por eso aquí la fila no dice "se cobra solo". */}
          <MesFixedGroup
            title="Los pagas tú"
            fixeds={groups.manual}
            total={budgetedTotal(groups.manual)}
            showAutoPay={false}
            {...groupProps}
          />
          <MesFixedGroup
            title="Se cobran solos"
            fixeds={groups.auto}
            total={budgetedTotal(groups.auto)}
            {...groupProps}
          >
            <p className="px-1 text-xs text-slate-400">
              Se registran solos el día de cobro, al abrir la app. Si el valor cambió, corrige el
              movimiento en Registro.
            </p>
          </MesFixedGroup>
          <MesFixedGroup
            title="No aplican este mes"
            fixeds={groups.notApplicable}
            {...groupProps}
          />

          <Link
            data-track="mes_configurar_fijos"
            to="/mas/fijos"
            className="mt-1 rounded-xl border border-slate-300 py-2.5 text-center text-sm font-medium text-slate-600"
          >
            Configurar mis fijos
          </Link>

          <MesFixedGroup
            title="Pagados"
            fixeds={groups.paid}
            total={data.totals.paidAmount}
            collapsed={!showPaid}
            headerAction={
              <button
                data-track="mes_ver_pagados"
                type="button"
                onClick={() => setShowPaid((shown) => !shown)}
                aria-expanded={showPaid}
                className="-my-2 px-1 py-2 text-xs font-semibold tracking-wide text-slate-500"
              >
                {showPaid ? 'OCULTAR' : 'VER'}
              </button>
            }
            {...groupProps}
          />
        </>
      )}

      <FixedActionsSheet
        fixed={selected}
        methodLabel={selected ? data.methodLabel(selected.paymentMethod) : ''}
        onClose={actions.closeSheet}
        onPay={actions.openPay}
        onLink={actions.openLink}
        onNotApplicable={(fixed) => void actions.handleNotApplicable(fixed)}
        onApplicable={(fixed) => void actions.handleApplicable(fixed)}
        onRevert={(fixed) => void actions.handleRevert(fixed)}
        onDelete={(fixed) => void actions.handleDelete(fixed)}
      />

      <PayFixedModal
        open={!!actions.paying}
        fixed={actions.paying}
        accounts={data.accounts}
        cards={data.cards}
        loans={data.loans}
        onClose={() => actions.setPaying(null)}
        onConfirm={actions.handlePay}
      />

      <LinkFixedModal
        key={actions.linking?.id ?? 'ninguno'}
        open={!!actions.linking}
        fixed={actions.linking}
        transactions={data.transactions}
        accounts={data.allAccounts}
        methodLabel={data.methodLabel}
        onClose={() => actions.setLinking(null)}
        onConfirm={actions.handleLink}
      />

      <FixedSyncModal
        open={actions.syncOpen}
        diff={data.syncDiff}
        monthLabel={formatMonthLabel(month)}
        categories={data.categories}
        cards={data.allCards}
        loans={data.allLoans}
        onApply={actions.handleApplySync}
        onClose={() => actions.setSyncOpen(false)}
      />
    </>
  );
}

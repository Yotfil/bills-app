import { useState } from 'react';
import { useSessionStore } from '../../store/sessionStore';
import { useUsagePrefsStore } from '../../store/usagePrefsStore';
import { listUsageDays } from '../../data/usageRepository';
import { flushUsage } from '../../data/usageTracker';
import { buildUsageExport } from '../../domain/usage';
import { APP_VERSION } from '../../lib/appVersion';
import { todayIsoDate } from '../../lib/date';
import { downloadJson } from '../../lib/download';
import { isIosDevice } from '../../lib/platform';
import { describeError } from '../../lib/firebaseError';

type ExportState =
  | { kind: 'idle' }
  | { kind: 'working' }
  | { kind: 'done'; days: number; events: number }
  | { kind: 'error'; message: string };

// Registro de uso en Ajustes: interruptor para medir (o no) cómo se usa la app en este dispositivo
// y descarga del archivo JSON para analizarlo después. El registro guarda comportamiento
// (pantallas, botones, tiempos), nunca conceptos ni montos exactos.
//
// En iPhone y iPad NO se ofrece la descarga: la ventana de "guardar archivo" de iOS deja colgado el
// almacenamiento local de la app (queda sin datos hasta recargar). El registro vive en el servidor,
// así que se descarga igual desde un computador, con los eventos de todos los dispositivos.
export function UsageLogSection() {
  const uid = useSessionStore((s) => s.user?.uid);
  const enabled = useUsagePrefsStore((s) => s.enabled);
  const setEnabled = useUsagePrefsStore((s) => s.setEnabled);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [state, setState] = useState<ExportState>({ kind: 'idle' });
  const canDownload = !isIosDevice();

  async function handleDownload() {
    if (!uid || state.kind === 'working') return;
    setState({ kind: 'working' });
    try {
      flushUsage(); // incluye lo que aún estaba en cola en este dispositivo
      const days = await listUsageDays(uid, { from: from || undefined, to: to || undefined });
      const file = buildUsageExport(days, APP_VERSION, new Date());
      if (file.totalEvents > 0) downloadJson(`mis-luks-uso-${todayIsoDate()}.json`, file);
      setState({ kind: 'done', days: file.days.length, events: file.totalEvents });
    } catch (err) {
      setState({ kind: 'error', message: describeError(err) });
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <label className="flex items-start justify-between gap-3">
        <span>
          <span className="block text-sm font-medium text-slate-800">Registro de uso</span>
          <span className="block text-xs text-slate-400">
            Guarda qué pantallas y botones usas y cuánto tardas en anotar, para mejorar la app. No
            guarda conceptos ni montos exactos.
          </span>
        </span>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          aria-label="Activar registro de uso en este dispositivo"
          className="mt-1 h-5 w-5"
        />
      </label>

      {canDownload ? (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs text-slate-400">
              Desde (opcional)
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-2 text-sm text-slate-700"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-slate-400">
              Hasta (opcional)
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-2 text-sm text-slate-700"
              />
            </label>
          </div>

          <button
            type="button"
            data-track="uso_descargar"
            onClick={() => void handleDownload()}
            disabled={state.kind === 'working'}
            className="mt-3 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-50"
          >
            {state.kind === 'working' ? 'Preparando…' : 'Descargar registro'}
          </button>
        </>
      ) : (
        <p className="mt-3 text-xs text-slate-500">
          Para descargar el registro, abre Mis Luks en un computador: Más › Ajustes. Incluye lo
          registrado en este dispositivo.
        </p>
      )}

      {state.kind === 'done' && (
        <p className="mt-2 text-xs text-slate-500">
          {state.events > 0
            ? `Descargado: ${state.events} eventos de ${state.days} día(s).`
            : 'Aún no hay eventos registrados en ese rango.'}
        </p>
      )}
      {state.kind === 'error' && (
        <p role="alert" className="mt-2 text-xs text-red-600">
          {state.message}
        </p>
      )}
    </div>
  );
}

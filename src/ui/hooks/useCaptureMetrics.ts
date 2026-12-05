import { useCallback, useEffect, useRef, type SyntheticEvent } from 'react';
import { track } from '../../data/usageTracker';
import type { CaptureMetricsOptions } from './CaptureMetricsOptions';
import type { CaptureSavedInfo } from './CaptureSavedInfo';

export type { CaptureMetricsOptions } from './CaptureMetricsOptions';
export type { CaptureSavedInfo } from './CaptureSavedInfo';

// Campos donde importa CUÁNTAS veces se tocó (cambiar de categoría 3 veces = duda), no solo si se usó.
const COUNTED_FIELDS = new Set(['type', 'category', 'hormiga']);
// Un formulario abierto y cerrado al instante sin tocar nada no es un abandono real.
const MIN_ABANDON_MS = 2000;

/**
 * Mide el formulario de captura para el registro de uso: cuánto tarda anotar un movimiento, qué
 * campos se tocan y cuántos formularios se abandonan. Es la métrica central de la app (§2: "cero
 * fricción al registrar").
 *
 * Uso: poner `data-field="..."` en cada campo y pasar `onFormEvent` a `onClickCapture` y
 * `onInputCapture` del <form>; llamar `saved` al guardar y `failed` (con un código) si hay error.
 *
 * Con `surface: 'anotar'` (formulario siempre a la vista) la captura no empieza al montar sino en el
 * primer toque, y tras guardar el siguiente toque abre una captura nueva. Si el dueño sigue en el
 * formulario completo ("Más opciones"), llamar `handedOff`: no es un abandono.
 */
export function useCaptureMetrics(mode: 'new' | 'edit', { surface }: CaptureMetricsOptions = {}) {
  const startsOnTouch = surface === 'anotar';
  const state = useRef({
    started: false,
    openedAt: 0,
    firstInputAt: null as number | null,
    fields: new Set<string>(),
    counts: {} as Record<string, number>,
    saved: false,
  });

  // Campos comunes de todos los eventos. El formulario completo no lleva `surface`, para seguir
  // siendo comparable con la línea base.
  const base = useCallback(() => (surface ? { mode, surface } : { mode }), [mode, surface]);

  const start = useCallback(
    (now: number) => {
      const s = state.current;
      s.started = true;
      s.openedAt = now;
      s.firstInputAt = null;
      s.fields = new Set();
      s.counts = {};
      s.saved = false;
      track('capture_open', base());
    },
    [base],
  );

  useEffect(() => {
    const s = state.current;
    s.started = false;
    if (!startsOnTouch) start(Date.now());

    return () => {
      const msOpen = Date.now() - s.openedAt;
      if (!s.started || s.saved || (s.fields.size === 0 && msOpen < MIN_ABANDON_MS)) return;
      // En Anotar, abrir la pantalla y salir sin tocar nada tampoco es un abandono.
      if (startsOnTouch && s.fields.size === 0) return;
      track('capture_abandon', { ...base(), msOpen, fields: [...s.fields].sort().join(',') });
    };
  }, [startsOnTouch, start, base]);

  const onFormEvent = useCallback(
    (event: SyntheticEvent) => {
      if (!(event.target instanceof Element)) return;
      const field = event.target.closest('[data-field]')?.getAttribute('data-field');
      if (!field) return;
      const s = state.current;
      const now = Date.now();
      if (!s.started) start(now);
      s.firstInputAt ??= now;
      s.fields.add(field);
      if (event.type === 'click' && COUNTED_FIELDS.has(field)) {
        s.counts[field] = (s.counts[field] ?? 0) + 1;
      }
    },
    [start],
  );

  const saved = useCallback(
    (info: CaptureSavedInfo) => {
      const s = state.current;
      const now = Date.now();
      s.saved = true;
      track('capture_save', {
        ...base(),
        ...info,
        msOpen: now - s.openedAt,
        msActive: now - (s.firstInputAt ?? now),
        fields: [...s.fields].sort().join(','),
        typeTaps: s.counts.type ?? 0,
        categoryTaps: s.counts.category ?? 0,
      });
      // Tras guardar el formulario puede seguir montado (edición, Anotar): la siguiente medición parte
      // de aquí. En Anotar, la siguiente captura empieza con el próximo toque.
      s.openedAt = now;
      s.firstInputAt = null;
      s.fields = new Set();
      s.counts = {};
      if (startsOnTouch) {
        s.started = false;
        s.saved = false;
      }
    },
    [base, startsOnTouch],
  );

  // `code` es un código fijo (p.ej. el de validación), nunca el mensaje mostrado al usuario:
  // los mensajes pueden incluir nombres de cuentas.
  const failed = useCallback((code: string) => track('capture_error', { ...base(), code }), [base]);

  /** La captura sigue en otro formulario ("Más opciones"): se registra como traspaso, no abandono. */
  const handedOff = useCallback(() => {
    const s = state.current;
    if (!s.started || s.fields.size === 0) return;
    track('capture_handoff', {
      ...base(),
      msOpen: Date.now() - s.openedAt,
      fields: [...s.fields].sort().join(','),
    });
    s.started = false;
    s.fields = new Set();
  }, [base]);

  return { onFormEvent, saved, failed, handedOff };
}

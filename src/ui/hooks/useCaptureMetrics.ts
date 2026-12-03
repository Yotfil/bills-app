import { useCallback, useEffect, useRef, type SyntheticEvent } from 'react';
import { track } from '../../data/usageTracker';
import type { CaptureSavedInfo } from './CaptureSavedInfo';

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
 */
export function useCaptureMetrics(mode: 'new' | 'edit') {
  const state = useRef({
    openedAt: 0,
    firstInputAt: null as number | null,
    fields: new Set<string>(),
    counts: {} as Record<string, number>,
    saved: false,
  });

  useEffect(() => {
    const s = state.current;
    s.openedAt = Date.now();
    s.firstInputAt = null;
    s.fields = new Set();
    s.counts = {};
    s.saved = false;
    track('capture_open', { mode });

    return () => {
      const msOpen = Date.now() - s.openedAt;
      if (s.saved || (s.fields.size === 0 && msOpen < MIN_ABANDON_MS)) return;
      track('capture_abandon', { mode, msOpen, fields: [...s.fields].sort().join(',') });
    };
  }, [mode]);

  const onFormEvent = useCallback((event: SyntheticEvent) => {
    if (!(event.target instanceof Element)) return;
    const field = event.target.closest('[data-field]')?.getAttribute('data-field');
    if (!field) return;
    const s = state.current;
    s.firstInputAt ??= Date.now();
    s.fields.add(field);
    if (event.type === 'click' && COUNTED_FIELDS.has(field)) {
      s.counts[field] = (s.counts[field] ?? 0) + 1;
    }
  }, []);

  const saved = useCallback(
    (info: CaptureSavedInfo) => {
      const s = state.current;
      const now = Date.now();
      s.saved = true;
      track('capture_save', {
        mode,
        ...info,
        msOpen: now - s.openedAt,
        msActive: now - (s.firstInputAt ?? now),
        fields: [...s.fields].sort().join(','),
        typeTaps: s.counts.type ?? 0,
        categoryTaps: s.counts.category ?? 0,
      });
      // Tras guardar el formulario puede seguir montado (edición): la siguiente medición parte de aquí.
      s.openedAt = now;
      s.firstInputAt = null;
      s.fields = new Set();
      s.counts = {};
    },
    [mode],
  );

  // `code` es un código fijo (p.ej. el de validación), nunca el mensaje mostrado al usuario:
  // los mensajes pueden incluir nombres de cuentas.
  const failed = useCallback((code: string) => track('capture_error', { mode, code }), [mode]);

  return { onFormEvent, saved, failed };
}

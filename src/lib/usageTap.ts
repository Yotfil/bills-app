import { scrubPath } from '../domain/usage';

/**
 * Identifica qué se tocó, para el evento `tap` del registro de uso.
 *
 * Privacidad: NUNCA se lee el texto del elemento (una fila de movimiento muestra concepto y
 * monto). Solo se usa el nombre fijo puesto a mano en `data-track`, o la ruta de un enlace.
 * Un botón sin marcar se cuenta como 'btn:?' (o 'btn:submit' si envía un formulario) para saber
 * cuánto uso queda sin identificar.
 */
export function tapId(target: Element | null): string | null {
  if (!target) return null;
  const tracked = target.closest('[data-track]');
  if (tracked) return tracked.getAttribute('data-track');

  const link = target.closest('a[href]');
  if (link) return `link:${scrubPath(link.getAttribute('href') ?? '')}`;

  const button = target.closest('button, [role="button"]');
  if (!button) return null;
  // Sin marcar, al menos se distingue el botón que envía un formulario del resto.
  return button.getAttribute('type') === 'submit' ? 'btn:submit' : 'btn:?';
}

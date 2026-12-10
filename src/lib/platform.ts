// Detección de plataforma. Solo para rodear fallos propios de un sistema, nunca para cambiar reglas
// de negocio.

/**
 * Dice si la app corre en un iPhone o iPad (cualquier navegador ahí usa el motor de Safari).
 * Los iPad modernos se presentan como Mac: se distinguen porque tienen pantalla táctil.
 */
export function isIosDevice(
  nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> = navigator,
): boolean {
  if (/iPhone|iPad|iPod/.test(nav.userAgent)) return true;
  return /Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1;
}

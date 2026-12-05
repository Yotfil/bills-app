// Opciones de la medición del formulario de captura (registro de uso, CLAUDE.md §5.12).
export interface CaptureMetricsOptions {
  // 'anotar' = la pantalla Anotar, donde el formulario está SIEMPRE a la vista (§16.1): abrir la
  // pantalla no es "abrir el formulario". La captura empieza en el primer toque, cada movimiento
  // anotado es una captura propia y todos los eventos llevan `surface: 'anotar'` para separarlos
  // del formulario completo.
  surface?: 'anotar';
}

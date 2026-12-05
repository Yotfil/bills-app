// Opciones de la medición del formulario de captura (registro de uso, CLAUDE.md §5.12).
export interface CaptureMetricsOptions {
  // Dónde se anota. Sin valor = el formulario completo de siempre, con los eventos idénticos a la
  // línea base.
  // - 'anotar': la pantalla Anotar, donde el formulario está SIEMPRE a la vista (§16.1). Abrir la
  //   pantalla no es "abrir el formulario": la captura empieza en el primer toque y cada movimiento
  //   anotado es una captura propia.
  // - 'mas_opciones': el formulario completo abierto desde Anotar con lo ya escrito. Mide igual que
  //   el de siempre, pero aparte, porque no arranca vacío.
  // Todos los eventos llevan `surface` para separarlos.
  surface?: 'anotar' | 'mas_opciones';
}

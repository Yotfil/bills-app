// Valores permitidos en las propiedades de un evento de uso: solo primitivos, para que el
// registro sea plano, pequeño y fácil de analizar.
export type UsageProps = Record<string, string | number | boolean | null>;

// Un evento del registro de uso: QUÉ se hizo en la app, nunca cuánto ni en qué se gastó.
// No lleva conceptos ni montos exactos (los montos van como rango, ver `amountBucket`).
export interface UsageEvent {
  at: number; // milisegundos epoch (hora del dispositivo)
  name: string; // p.ej. 'screen_view', 'tap', 'capture_save'
  screen: string; // ruta de la pantalla, con los ids reemplazados por ':id'
  props?: UsageProps;
}

// Lo que el rastreador de uso necesita saber de la sesión actual. `uid` null = sin sesión:
// los eventos esperan en cola hasta que haya a quién atribuirlos.
export interface UsageTrackerConfig {
  uid: string | null;
  enabled: boolean;
  deviceId: string;
}

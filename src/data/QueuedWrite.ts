// Escritura ya aplicada en el dispositivo pero quizá no confirmada por el servidor (CLAUDE.md §3,
// offline-first). La pantalla ya muestra el cambio (Firestore lo pone en su caché local al instante);
// `synced` resuelve cuando el servidor lo confirma —sin red, al reconectar— y rechaza si el servidor
// lo rechaza. Quien la recibe DEBE manejar el rechazo de `synced` (p.ej. avisar al usuario).
export interface QueuedWrite {
  synced: Promise<void>;
}

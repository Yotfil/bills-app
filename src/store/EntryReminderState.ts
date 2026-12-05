// Aviso "Ayer no anotaste nada" de la pantalla Anotar (CLAUDE.md §16.1). Si el dueño dice que ese día
// no gastó nada, el aviso no vuelve a salir por ESE día (otro día sin anotar sí avisa).
export interface EntryReminderState {
  dismissedDay: string | null; // 'YYYY-MM-DD' del último día cuyo aviso se cerró
  dismiss: (day: string) => void;
}

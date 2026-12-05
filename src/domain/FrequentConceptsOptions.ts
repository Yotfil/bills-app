// Opciones de los botones "Tus frecuentes" de la captura (CLAUDE.md §16.1).
export interface FrequentConceptsOptions {
  limit?: number; // cuántos botones mostrar (por defecto 4)
  minCount?: number; // veces mínimas para considerarse frecuente (por defecto 2)
  sinceMillis?: number; // descarta los que no se usan desde esta fecha (frecuentes "vigentes")
}

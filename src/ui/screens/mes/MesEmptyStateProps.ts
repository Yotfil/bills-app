export interface MesEmptyStateProps {
  templateCount: number; // fijos configurados (activos) que se generarían
  generating: boolean;
  onGenerate: () => void;
}

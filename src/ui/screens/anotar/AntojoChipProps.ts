export interface AntojoChipProps {
  active: boolean;
  suggested: boolean; // lo puso la app (no el dueño): se muestra "sugerido"
  onToggle: (next: boolean) => void;
}

import type { CuadrarTarget } from './CuadrarTarget';

export interface CuadrarSheetProps {
  target: CuadrarTarget | null;
  onClose: () => void;
}

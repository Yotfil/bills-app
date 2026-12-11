import { Modal } from '../../components/Modal';
import { CuadrarForm } from './CuadrarForm';
import type { CuadrarSheetProps } from './CuadrarSheetProps';

// Hoja de Cuadrar (CLAUDE.md §5.7; Etapa 2, PR 11): reemplaza a "Reconciliar" en cuentas, tarjetas y
// créditos. El formulario se monta de nuevo por cada entidad, para no arrastrar lo escrito en otra.
export function CuadrarSheet({ target, onClose }: CuadrarSheetProps) {
  if (!target) return null;
  return (
    <Modal open title={`Cuadrar ${target.name}`} onClose={onClose}>
      <CuadrarForm key={`${target.kind}:${target.id}`} target={target} onClose={onClose} />
    </Modal>
  );
}

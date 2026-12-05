import type { EntityRef } from './types';

// Un medio que se puede elegir al anotar: una cuenta, una tarjeta o un crédito, con su nombre visible.
export interface EntryRefOption {
  ref: EntityRef;
  label: string;
}

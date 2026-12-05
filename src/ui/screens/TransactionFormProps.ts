import type { Transaction } from '../../domain/types';
import type { TransactionFormPrefill } from './TransactionFormPrefill';

export interface TransactionFormProps {
  existing?: Transaction;
  prefill?: TransactionFormPrefill; // movimiento nuevo con lo ya escrito en Anotar ("Más opciones")
  onDone: () => void;
}

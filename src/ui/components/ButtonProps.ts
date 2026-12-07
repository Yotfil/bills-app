import type { ReactNode } from 'react';

export interface ButtonProps {
  onClick: () => void;
  variant?: 'primary' | 'secondary';
  disabled?: boolean;
  // Nombre FIJO para el registro de uso (§5.12): nunca texto que pueda traer datos del dueño.
  dataTrack?: string;
  children: ReactNode;
}

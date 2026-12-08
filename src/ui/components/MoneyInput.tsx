import type { InputHTMLAttributes, Ref } from 'react';
import { digitsOnly, formatThousands, pastedCopDigits } from '../../lib/currency';

// Campo de monto en COP (CLAUDE.md §3): muestra el valor con separador de miles (1.000) mientras
// se escribe. Al PEGAR, el valor pegado reemplaza lo que había y se interpreta con sus decimales
// ("45.000,00" son 45.000, no 4.500.000); sacarle solo los dígitos lo multiplicaría por 100. El estado
// del formulario sigue siendo el ENTERO crudo en string ("1000"), así que la lógica de guardado
// no cambia. Usa type="text" porque <input type="number"> no admite los puntos de miles.
//
// `value` = dígitos crudos (''=vacío). `onChange` recibe los dígitos crudos ya normalizados.
interface MoneyInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'inputMode'> {
  value: string;
  onChange: (digits: string) => void;
  ref?: Ref<HTMLInputElement>; // React 19: el ref llega como prop (p.ej. para enfocar tras guardar)
}

export function MoneyInput({ value, onChange, ...rest }: MoneyInputProps) {
  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      value={formatThousands(value)}
      onChange={(e) => onChange(digitsOnly(e.target.value))}
      onPaste={(e) => {
        e.preventDefault();
        const digits = pastedCopDigits(e.clipboardData.getData('text'));
        if (digits !== '') onChange(digits); // pegar algo sin número no borra lo escrito
      }}
    />
  );
}

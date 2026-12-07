import { normalizeDecimalText, pastedDecimalText } from '../../lib/currency';
import type { DecimalInputProps } from './DecimalInputProps';

// Campo de monto en DIVISA (USD, EUR…): a diferencia de MoneyInput (COP entero, §3), acepta
// hasta 2 decimales. Se muestra con coma decimal (es-CO) y el estado del formulario guarda el
// texto crudo con punto ("1234.56"). Sin separador de miles en vivo: en es-CO el punto de miles
// chocaría con el punto decimal del teclado, y es un campo de baja frecuencia. Por eso al ESCRIBIR
// el primer separador siempre es el decimal. Al PEGAR sí se entienden los miles ("1.250,00"), que es
// como la app muestra estos montos: el valor pegado reemplaza lo que había.
export function DecimalInput({ value, onChange, ...rest }: DecimalInputProps) {
  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      value={value.replace('.', ',')}
      onChange={(e) => onChange(normalizeDecimalText(e.target.value))}
      onPaste={(e) => {
        e.preventDefault();
        const raw = pastedDecimalText(e.clipboardData.getData('text'));
        if (raw !== '') onChange(raw); // pegar algo sin número no borra lo escrito
      }}
    />
  );
}

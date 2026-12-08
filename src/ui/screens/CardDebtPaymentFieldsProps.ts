export interface CardDebtPaymentFieldsProps {
  currencies: string[]; // divisas con deuda en la tarjeta (cardPaymentCurrencies); nunca vacío aquí
  currency: string; // '' = a la deuda en pesos; si no, la divisa elegida
  onCurrencyChange: (currency: string) => void;
  foreignText: string; // lo abonado en la divisa, tal como se escribe
  onForeignTextChange: (text: string) => void;
  pesosAmount: number; // los pesos que salen de la cuenta (el monto de arriba), para la tasa implícita
}

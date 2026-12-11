// Totales de los fijos de un mes para la pantalla Mes (Etapa 3, D16 y D21). Sin "Destinado": un fijo
// está pagado o sin pagar, y "este mes no aplica" queda aparte.
export interface MesTotals {
  paidAmount: number; // lo pagado: el monto real de cada pago (o el presupuestado si no se guardó)
  unpaidAmount: number; // "falta por salir": el monto presupuestado de los que siguen sin pagar
  counts: {
    paid: number;
    unpaid: number;
    notApplicable: number; // fuera de "N de M pagados"
    total: number; // los que aplican este mes: pagados + sin pagar
  };
}

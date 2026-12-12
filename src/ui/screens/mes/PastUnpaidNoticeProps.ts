import type { MonthUnpaidCount } from '../../../domain/mesFixeds';

export interface PastUnpaidNoticeProps {
  months: MonthUnpaidCount[]; // meses pasados con fijos sin pagar, del más reciente al más viejo
  currentMonth: string; // 'YYYY-MM': para nombrar con su año los meses de otro año
  onOpenMonth: (month: string) => void;
}

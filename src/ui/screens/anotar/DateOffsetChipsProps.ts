import type { DaysAgo } from '../../../domain/quickEntry';

export interface DateOffsetChipsProps {
  value: DaysAgo;
  onChange: (daysAgo: DaysAgo) => void;
}

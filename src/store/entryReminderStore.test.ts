import { describe, expect, it } from 'vitest';
import { useEntryReminderStore } from './entryReminderStore';

describe('entryReminderStore', () => {
  it('recuerda el último día cuyo aviso se cerró', () => {
    expect(useEntryReminderStore.getState().dismissedDay).toBeNull();
    useEntryReminderStore.getState().dismiss('2026-12-04');
    expect(useEntryReminderStore.getState().dismissedDay).toBe('2026-12-04');
    useEntryReminderStore.getState().dismiss('2026-12-05');
    expect(useEntryReminderStore.getState().dismissedDay).toBe('2026-12-05');
  });
});

import { clearLedgerTables } from '@/services/database';
import { useCoachStore } from '@/store/coach-store';
import { useEventStore } from '@/store/event-store';
import { useLifeStore } from '@/store/life-store';
import { useProcessedStore } from '@/store/processed-store';
import { useSubscriptionStore } from '@/store/subscription-store';

export async function resetLocalData() {
  await clearLedgerTables();
  useEventStore.getState().replaceAll([]);
  useLifeStore.getState().replaceAll([]);
  useSubscriptionStore.getState().replaceAll([]);
  useProcessedStore.getState().replaceAll([]);
  useCoachStore.getState().replacePins([]);
  useCoachStore.getState().startNewChat();
}

import {
  loadEvents,
  loadProcessedHashes,
  loadSubscriptions,
  loadLifeItems,
  loadItemStates,
  loadCoachPins,
} from '@/services/database';
import { hydrateImaginePrompt } from '@/services/imagine-prompt';
import { loadAppSettings } from '@/services/settings-persist';
import { useCoachStore } from '@/store/coach-store';
import { useEventStore } from '@/store/event-store';
import { useLifeStore } from '@/store/life-store';
import { useProcessedStore } from '@/store/processed-store';
import { useSettingsStore } from '@/store/settings-store';
import { useSubscriptionStore } from '@/store/subscription-store';
import { isUpcomingPlan } from '@/utils/information';

export async function hydrateApp() {
  const [events, subscriptions, hashes, settings, life, states, pins] =
    await Promise.all([
      loadEvents(),
      loadSubscriptions(),
      loadProcessedHashes(),
      loadAppSettings(),
      loadLifeItems(),
      loadItemStates(),
      loadCoachPins(),
      hydrateImaginePrompt(),
    ]);

  useEventStore.getState().replaceAll(events.filter((item) => isUpcomingPlan(item)));
  useLifeStore.getState().replaceAll(life.filter((item) => item.type !== 'transaction'), states);
  useSubscriptionStore.getState().replaceAll(subscriptions.filter((item) => !item.id.startsWith('app-')));
  useProcessedStore.getState().replaceAll(hashes);
  useSettingsStore.getState().replaceAll(settings);
  useCoachStore.getState().replacePins(pins);
}

import { useEventStore } from '@/store/event-store';
import { useLifeStore } from '@/store/life-store';
import { useSubscriptionStore } from '@/store/subscription-store';
import { useUiStore } from '@/store/ui-store';
import { agendaGroups } from '@/utils/life-agenda';
import { briefFactHash, dayBriefFacts, localHomeBrief } from '@/utils/home-brief';
import { regionalHolidays } from '@/utils/regional-holidays';
import { relevantEvents } from '@/utils/relevant-events';
import { confirmedRenewals } from '@/utils/renewals';

function currentBriefInput() {
  const now = new Date();
  const life = useLifeStore.getState();
  const events = useEventStore.getState().items;
  const subscriptions = useSubscriptionStore.getState().items;
  const groups = agendaGroups(
    [
      ...life.items,
      ...relevantEvents([...events, ...regionalHolidays(now)], life.states, now),
      ...confirmedRenewals(subscriptions, life.states),
    ],
    life.states,
    now,
  );
  return {
    local: localHomeBrief(groups),
    facts: dayBriefFacts(groups),
  };
}

export async function refreshHomeBrief() {
  const input = currentBriefInput();
  const hash = briefFactHash(input.facts || input.local);
  const store = useUiStore.getState();
  if (store.homeBrief && store.homeBriefHash === hash) {
    return store.homeBrief;
  }
  store.setHomeBrief(input.local, hash);

  return input.local;
}

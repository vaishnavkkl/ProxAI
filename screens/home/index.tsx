import Ionicons from '@expo/vector-icons/Ionicons';
import { useIsFocused } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppPressable as Pressable } from '@/components/app-pressable';
import { LogoLoader as ActivityIndicator } from '@/components/logo-loader';


import { AppText } from '@/components/app-text';
import { MailAccountPicker } from '@/components/mail-account-picker';
import { ScreenScaffold } from '@/components/screen-scaffold';
import { LifeAgenda } from '@/components/life-agenda';
import { ProgressMeter } from '@/components/progress-meter';
import { TypedLine } from '@/components/typed-line';
import { useLifeStore } from '@/store/life-store';
import { useMessageRefresh } from '@/hooks/use-message-refresh';
import { refreshHomeBrief } from '@/services/home-brief';
import { useEventStore } from '@/store/event-store';
import { useSubscriptionStore } from '@/store/subscription-store';
import { useUiStore } from '@/store/ui-store';
import { borderRadius, colors, spacing } from '@/styles';
import { briefFactHash, dayBriefFacts, localHomeBrief } from '@/utils/home-brief';
import { agendaGroups } from '@/utils/life-agenda';
import { regionalHolidays } from '@/utils/regional-holidays';
import { relevantEvents } from '@/utils/relevant-events';
import { confirmedRenewals } from '@/utils/renewals';

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) {
    return 'Good morning';
  }
  if (hour < 17) {
    return 'Good afternoon';
  }
  return 'Good evening';
}

export function Home() {
  return (
    <ScreenScaffold scroll={false}>
      <DashboardHeader />
      <LifeAgenda />
    </ScreenScaffold>
  );
}

function DashboardHeader() {
  const { refresh, openResources, mailChoices, pickMail, skipMail } = useMessageRefresh();
  const focused = useIsFocused();
  const busy = useUiStore((s) => s.isProcessing);
  const progress = useUiStore((s) => s.llmProgress);
  const label = useUiStore((s) => s.llmLabel);
  const storedBrief = useUiStore((s) => s.homeBrief);
  const storedHash = useUiStore((s) => s.homeBriefHash);
  const life = useLifeStore((s) => s.items);
  const states = useLifeStore((s) => s.states);
  const events = useEventStore((s) => s.items);
  const subscriptions = useSubscriptionStore((s) => s.items);
  const now = new Date();
  const groups = agendaGroups(
    [...life, ...relevantEvents([...events, ...regionalHolidays(now)], states, now), ...confirmedRenewals(subscriptions, states)],
    states,
    now,
  );
  const local = localHomeBrief(groups);
  const hash = briefFactHash(dayBriefFacts(groups) || local);
  const brief = storedBrief && storedHash === hash ? storedBrief : local;


  useEffect(() => {
    if (busy) {
      return;
    }
    void refreshHomeBrief();
  }, [busy, hash]);

  return (
    <View style={styles.header}>
      {mailChoices ? <MailAccountPicker accounts={mailChoices} onPick={pickMail} onSkip={skipMail} /> : null}
      <View style={styles.topRow}>
        <View style={styles.topCopy}>
          <AppText variant="caption" style={styles.muted}>PROXAI</AppText>
          <AppText variant="h3">{greeting()}</AppText>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh calendar and screenshots" accessibilityState={{ disabled: busy }} disabled={busy} onPress={refresh} style={styles.scanButton}>
          {busy ? <ActivityIndicator size="small" color={colors.primary[600]} /> : <Ionicons name="refresh-outline" size={19} color={colors.primary[600]} />}
          <AppText variant="labelSmall" style={styles.blue}>{busy ? 'Scanning' : 'Refresh'}</AppText>
        </Pressable>
      </View>
      <View collapsable={false} style={styles.briefSlot}>
        <TypedLine numberOfLines={3} replayToken={Number(focused)} style={styles.brief} text={brief} variant="bodyRegular" />
      </View>
      <View style={styles.topRow}>
        <AppText variant="bodySmall" style={styles.muted}>{now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</AppText>
        <Pressable accessibilityRole="button" accessibilityLabel="View scan and resource details" onPress={openResources} style={styles.resourceLink}>
          <Ionicons name="pulse-outline" size={16} color={colors.neutral[600]} />
          <AppText variant="caption" style={styles.muted}>Activity</AppText>
        </Pressable>
      </View>
      {busy ? <View style={styles.scanStatus}>
        <ProgressMeter progress={progress} label={label || 'Checking for updates…'} />
      </View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.xs },
  briefSlot: {
    minHeight: 42,
    justifyContent: 'flex-start',
  },
  brief: { color: colors.neutral[700] },
  muted: { color: colors.neutral[600] },
  blue: { color: colors.primary[600] },
  scanButton: { minHeight: 48, paddingHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.primary[50], borderRadius: borderRadius.full },
  resourceLink: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingLeft: spacing.md },
  scanStatus: { padding: spacing.md, gap: spacing.sm, backgroundColor: colors.primary[50], borderRadius: borderRadius.md },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topCopy: {
    flex: 1,
    gap: spacing.xs,
  },
});

import { useState } from 'react';
import { type Href, useRouter } from 'expo-router';

import { listMailAccounts, requestCalendarAccess } from '@/services/device-calendar';
import { processRefreshMessages } from '@/services/llm-service';
import { useSettingsStore } from '@/store/settings-store';
import { useUiStore } from '@/store/ui-store';
import { isModelTimeout } from '@/services/model-deadline';
import { paintFeedback } from '@/utils/paint-feedback';

let pendingMailPick: ((account: string | null) => void) | null = null;

export function useMessageRefresh() {
  const router = useRouter();
  const setProcessing = useUiStore((s) => s.setProcessing);
  const setWorkKind = useUiStore((s) => s.setWorkKind);
  const setProgress = useUiStore((s) => s.setProgress);
  const setToast = useUiStore((s) => s.setToast);
  const [mailChoices, setMailChoices] = useState<string[] | null>(null);

  function openResources() {
    router.push('/processing' as Href);
  }

  function pickMail(account: string) {
    useSettingsStore.getState().setGoogleAccount(account);
    pendingMailPick?.(account);
    pendingMailPick = null;
    setMailChoices(null);
  }

  function skipMail() {
    pendingMailPick?.(null);
    pendingMailPick = null;
    setMailChoices(null);
  }

  async function chooseMailAccount(accounts: string[]): Promise<string | null> {
    return new Promise((resolve) => {
      pendingMailPick = resolve;
      setMailChoices(accounts);
    });
  }

  async function refresh() {
    if (useUiStore.getState().isProcessing || mailChoices) {
      return;
    }

    let skipMailScan = false;
    setProcessing(true);
    setWorkKind('scan');
    setProgress(0.01, 'Preparing scan…');
    await paintFeedback();
    try {
      await requestCalendarAccess();
      const accounts = await listMailAccounts();
      const saved = useSettingsStore.getState().googleAccount;
      if (accounts.length === 1 && saved !== accounts[0]) {
        useSettingsStore.getState().setGoogleAccount(accounts[0]);
      }
      if (accounts.length > 1 && !accounts.includes(saved)) {
        const picked = await chooseMailAccount(accounts);
        if (!picked) {
          skipMailScan = true;
        }
      }
    } catch {
    }

    setProcessing(true);
    setWorkKind('scan');
    setProgress(0.02, 'Scanning this phone…');
    setToast({ kind: 'info', message: 'Checking calendar and screenshots…' });

    try {
      const result = await processRefreshMessages((progress, label) => {
        setProgress(progress, label);
      }, { skipMail: skipMailScan });

      const found = result.events + (result.screenshotItems ?? 0);
      const extras = [
        result.events ? `${result.events} calendar` : '',
        result.screenshots ? `${result.screenshots} screenshots, ${result.screenshotItems ?? 0} new items` : '',
      ]
        .filter(Boolean)
        .join(', ');
      const read = extras ? ` ${extras}.` : '';

      if (found > 0) {
        setToast({
          kind: 'success',
          message: `Found ${found} new items.${read}`,
        });
        return;
      }

      if (result.skipReason) {
        setToast({
          kind: 'info',
          message: `${result.skipReason}${read}`,
        });
        return;
      }

      setToast({
        kind: 'info',
        message: 'No new calendar or screenshot items.',
      });
    } catch (error) {
      setToast({
        kind: 'info',
        message: isModelTimeout(error) ? (error as Error).message : 'Scan stopped early. Anything already found is saved. Tap Refresh to continue.',
      });
    } finally {
      setProcessing(false);
      setProgress(0, '');
    }
  }

  return { refresh, openResources, mailChoices, pickMail, skipMail };
}

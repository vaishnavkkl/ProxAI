import { importGoogleSources } from '@/services/device-calendar';
import { isModelTimeout } from '@/services/model-deadline';
import { ensureParserRevision } from '@/services/parser-revision';
import { notifyScanResult } from '@/services/reminders';
import { scanScreenshots, screenshotsEnabled } from '@/services/screenshot-scanner';
import { refreshHomeBrief } from '@/services/home-brief';
import { getLlmRuntime } from './llm-runtime';
import type { BatchResult, CoachTurn, LlmAvailability, ProgressFn } from './llm-runtime-types';

export async function getModelAvailability(): Promise<LlmAvailability> { return getLlmRuntime().getAvailability(); }
export { getLlmRuntime } from './llm-runtime';
export async function downloadSelectedModel(onProgress: ProgressFn): Promise<void> { return getLlmRuntime().downloadSelectedModel(onProgress); }
export async function switchOnDeviceModel(onProgress: ProgressFn): Promise<void> { return getLlmRuntime().switchOnDeviceModel(onProgress); }
export async function unloadModelFromMemory(): Promise<boolean> { return getLlmRuntime().unloadFromMemory(); }
export async function releaseLlmSlot(): Promise<void> { return getLlmRuntime().releaseLlmSlot(); }
export function getModelRamState() { return getLlmRuntime().getRamState(); }
export async function askCoach(
  question: string,
  onProgress: ProgressFn,
  history: CoachTurn[] = [],
  onToken?: (text: string) => void,
  options?: import('./llm-runtime-types').ReplyOptions,
): Promise<string> {
  return getLlmRuntime().askCoach(question, onProgress, history, onToken, options);
}
export async function loadCoachSession(onProgress: ProgressFn): Promise<void> { return getLlmRuntime().acquireCoachSession(onProgress); }
export async function unloadCoachSession(): Promise<void> { return getLlmRuntime().releaseCoachSession(); }
export function interruptCoach(): void { getLlmRuntime().interruptGeneration(); }
let scanning = false;

export async function processRefreshMessages(onProgress: ProgressFn, options: { skipMail?: boolean } = {}): Promise<BatchResult> {
  const result: BatchResult = { events: 0, errors: 0 };
  if (scanning) return { ...result, skipReason: 'A scan is already running.' };
  scanning = true;
  const runtime = getLlmRuntime();
  let scanningImages = false;
  try {
    if (!options.skipMail) {
      onProgress(0.1, 'Checking Calendar');
      try {
        const google = await importGoogleSources();
        result.events += google.events;
      } catch { result.errors++; }
    }
    if (await screenshotsEnabled()) {
      await ensureParserRevision();
      const availability = await runtime.getAvailability().catch(() => ({ status: 'unavailable' }));
      runtime.beginScan?.();
      scanningImages = true;
      try {
        const shots = await scanScreenshots(new Date(), (label) => onProgress(0.5, label), availability.status === 'available'
          ? (messages) => runtime.inferUnmatched(messages, onProgress) : undefined);
        result.screenshots = shots.read; result.screenshotItems = shots.added; result.errors += shots.errors;
      } catch (error) {
        if (isModelTimeout(error)) throw error;
        result.errors++;
        result.skipReason = error instanceof Error ? error.message : 'Screenshot scan could not finish.';
      }
    }
    await notifyScanResult({ events: result.events, life: result.screenshotItems ?? 0, bills: 0 });
    await refreshHomeBrief().catch(() => undefined);
  } catch (error) {
    if (isModelTimeout(error)) throw error;
    result.errors++;
    result.skipReason = 'Scan stopped early. Saved pages are kept; Refresh retries unfinished scans.';
  } finally {
    if (scanningImages) await runtime.endScan?.();
    scanning = false;
    onProgress(1, 'Done');
  }
  return result;
}

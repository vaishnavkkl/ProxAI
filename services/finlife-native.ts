import { requireOptionalNativeModule } from 'expo';

import type { NativeCalendarRow, NativeImageFolder, NativeMemorySnapshot, NativeScreenshot } from '@/modules/finlife-native';

type FinlifeNativeModule = {
  cancelModelDownloads?: () => Promise<number>;
  getMemorySnapshot: () => Promise<NativeMemorySnapshot>;
  releaseAppMemory?: () => Promise<NativeMemorySnapshot>;
  getCalendarEvents?: (
    startMillis: number,
    endMillis: number,
    limit?: number,
    account?: string,
  ) => Promise<NativeCalendarRow[]>;
  getCalendarAccounts?: () => Promise<string[]>;
  getImageFolders?: () => Promise<NativeImageFolder[]>;
  getScreenshotPage?: (since: number, until: number, afterId: number, folders?: string[]) => Promise<NativeScreenshot[]>;
  getScreenshotHash?: (uri: string) => Promise<string>;
  recognizeScreenshot?: (uri: string) => Promise<string>;
  recognizeMalayalamScreenshot?: (uri: string) => Promise<string>;
  beginChatOcr?: () => Promise<void>;
  endChatOcr?: () => Promise<void>;
  recognizeChatImage?: (uri: string, malayalam: boolean) => Promise<string>;
  saveGeneratedImage?: (uri: string) => Promise<string>;
};

export function getFinlifeNative(): FinlifeNativeModule | null {
  return requireOptionalNativeModule<FinlifeNativeModule>('FinlifeNative');
}

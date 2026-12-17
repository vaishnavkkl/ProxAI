import type { ParsedItem } from '@/types/llm-output';
import type { IncomingMessage } from '@/types/incoming-message';

export type LlmAvailability = {
  status: 'unavailable' | 'available';
  reason: string;
};

export type BatchResult = {
  events: number;
  errors: number;
  screenshots?: number;
  screenshotItems?: number;
  skipReason?: string;
};

export type ProgressFn = (progress: number, label: string) => void;

export type CoachTurn = {
  role: 'user' | 'assistant';
  text: string;
};

export type LlmRamState = {
  loaded: boolean;
};

export type ReplyOptions = { retry?: boolean; onLimit?: () => void };
export type LlmRuntime = {
  beginScan?: () => void;
  endScan?: () => Promise<void>;
  getAvailability: () => Promise<LlmAvailability>;
  inferUnmatched: (messages: IncomingMessage[], onProgress: ProgressFn) => Promise<ParsedItem[]>;
  askCoach: (
    question: string,
    onProgress: ProgressFn,
    history?: CoachTurn[],
    onToken?: (text: string) => void,
    options?: ReplyOptions,
  ) => Promise<string>;
  acquireCoachSession: (onProgress: ProgressFn) => Promise<void>;
  releaseCoachSession: () => Promise<void>;
  interruptGeneration: () => void;
  downloadSelectedModel: (onProgress: ProgressFn) => Promise<void>;
  switchOnDeviceModel: (onProgress: ProgressFn) => Promise<void>;
  unloadFromMemory: () => Promise<boolean>;
  /** Caller must already hold exclusiveInference. Never nest exclusive. */
  releaseLlmSlot: () => Promise<void>;
  getRamState: () => LlmRamState;
};

export const UNAVAILABLE_WEB: LlmAvailability = {
  status: 'unavailable',
  reason: 'On-device model is off in Expo Go. Use a development build for ExecuTorch.',
};

export function emptyRuntime(): LlmRuntime {
  return {
    getAvailability: async () => UNAVAILABLE_WEB,
    inferUnmatched: async () => [],
    askCoach: async () => '',
    acquireCoachSession: async () => undefined,
    releaseCoachSession: async () => undefined,
    interruptGeneration: () => undefined,
    downloadSelectedModel: async () => {
      throw new Error('unavailable');
    },
    switchOnDeviceModel: async () => {
      throw new Error('unavailable');
    },
    unloadFromMemory: async () => false,
    releaseLlmSlot: async () => undefined,
    getRamState: () => ({ loaded: false }),
  };
}

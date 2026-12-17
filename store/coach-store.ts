import type { NewsItem } from '@/services/chat-news';
import { create } from 'zustand';

import { deleteCoachPin, saveCoachPin } from '@/services/database';
import { MAX_COACH_PINS, summarizeCoachPin, type CoachPin } from '@/utils/coach-pin';

export type CoachBubble = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  at: number;
  pending?: boolean;
  sources?: NewsItem[];
  article?: NewsItem;
  steps?: string[];
  elapsedMs?: number;
  truncated?: boolean;
};

type CoachState = {
  // Only append and reset change the list structure. Streaming updates replace individual messages.
  messageIds: string[];
  messages: CoachBubble[];
  pins: CoachPin[];
  busy: boolean;
  status: string;
  pendingAsk: string | null;
  epoch: number;
  append: (role: CoachBubble['role'], text: string, pending?: boolean, article?: NewsItem) => CoachBubble;
  finish: (id: string) => void;
  resume: (id: string, prefix: string) => void;
  markTruncated: (id: string) => void;
  patch: (id: string, text: string, sources?: NewsItem[]) => void;
  setBusy: (busy: boolean) => void;
  setStatus: (status: string) => void;
  setPendingAsk: (pendingAsk: string | null) => void;
  startNewChat: () => void;
  startFreshAsk: (pendingAsk: string) => void;
  replacePins: (pins: CoachPin[]) => void;
  togglePin: (message: CoachBubble) => Promise<void>;
  removePin: (id: string) => Promise<void>;
};

let nextId = 1;
let nextPin = 1;

export const useCoachStore = create<CoachState>((set, get) => ({
  messageIds: [],
  messages: [],
  pins: [],
  busy: false,
  status: '',
  pendingAsk: null,
  epoch: 0,
  append: (role, text, pending = false, article) => {
    const bubble: CoachBubble = { id: `coach-${nextId}`, role, text, at: Date.now(), pending, article };
    nextId += 1;
    set((state) => ({ messageIds: [...state.messageIds, bubble.id], messages: [...state.messages, bubble] }));
    return bubble;
  },
  patch: (id, text, sources) => {
    set((state) => {
      const index = state.messageIds.lastIndexOf(id);
      const item = state.messages[index];
      if (!item || (item.text === text && item.sources === sources)) return state;
      const messages = state.messages.slice();
      messages[index] = { ...item, text, sources };
      return { messages };
    });
  },
  resume: (id, prefix) => set(state => ({
    messages: state.messages.map(item => item.id === id
      ? { ...item, text: prefix, pending: true, truncated: false, steps: [], at: Date.now() } : item),
  })),
  markTruncated: id => set(state => ({
    messages: state.messages.map(item => item.id === id ? { ...item, truncated: true } : item),
  })),
  finish: (id) => set((state) => ({
    messages: state.messages.map((item) => item.id === id && item.pending
      ? { ...item, pending: false, elapsedMs: Date.now() - item.at, at: item.role === 'assistant' ? Date.now() : item.at }
      : item),
  })),
  setBusy: (busy) => set({ busy, status: busy ? 'Preparing reply…' : '' }),
  setStatus: (status) => set((state) => {
    const last = state.messages.at(-1);
    if (!status || !last?.pending || last.role !== 'assistant' || last.steps?.at(-1) === status) return { status };
    const steps = [...(last.steps ?? []), status];
    return { status, messages: [...state.messages.slice(0, -1), { ...last, steps }] };
  }),
  setPendingAsk: (pendingAsk) => set({ pendingAsk }),
  startNewChat: () => {
    set((state) => ({
      messageIds: [],
      messages: [],
      busy: false,
      status: '',
      pendingAsk: null,
      epoch: state.epoch + 1,
    }));
  },
  startFreshAsk: (pendingAsk) => {
    set((state) => ({
      messageIds: [],
      messages: [],
      busy: false,
      status: '',
      pendingAsk,
      epoch: state.epoch + 1,
    }));
  },
  replacePins: (pins) => set({ pins }),
  togglePin: async (message) => {
    const existing = get().pins.find((pin) => pin.messageId === message.id);
    if (existing) {
      await deleteCoachPin(existing.id);
      set({ pins: get().pins.filter((pin) => pin.id !== existing.id) });
      return;
    }
    const pin: CoachPin = {
      id: `pin-${nextPin}`,
      messageId: message.id,
      summary: summarizeCoachPin(message.text),
      at: Date.now(),
    };
    nextPin += 1;
    await saveCoachPin(pin);
    const next = [pin, ...get().pins];
    const kept = next.slice(0, MAX_COACH_PINS);
    const dropped = next.slice(MAX_COACH_PINS);
    for (const extra of dropped) {
      await deleteCoachPin(extra.id);
    }
    set({ pins: kept });
  },
  removePin: async (id) => {
    await deleteCoachPin(id);
    set({ pins: get().pins.filter((pin) => pin.id !== id) });
  },
}));

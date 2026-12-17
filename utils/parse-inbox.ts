import type { ParsedItem } from '@/types/llm-output';
import type { IncomingMessage } from '@/types/incoming-message';
import { isCardMirrorMessage } from '@/utils/card-sms';
import { parseLifeMessage } from '@/utils/life-parsers';
import { parseExtendedLifeMessage } from '@/utils/life-extraction';
import { parseRenewal } from '@/utils/renewals';
import { sanitizeParsedItem } from '@/utils/money-amount';

export function parseInbox(messages: IncomingMessage[]) {
  const parsed: ParsedItem[] = [];
  const unmatched: IncomingMessage[] = [];
  let dropped = 0;

  for (const message of messages) {
    const life = parseExtendedLifeMessage(message);
    const renewal = parseRenewal(message);
    if (!life && !renewal && isCardMirrorMessage(message.body)) {
      dropped += 1;
      continue;
    }
    const rawItems = [life ?? renewal ?? parseLifeMessage(message)].filter((item): item is ParsedItem => item != null);
    if (!rawItems.length) unmatched.push(message);
    for (const raw of rawItems) {
      const item = sanitizeParsedItem(raw, [message.body]);
      if (!item) continue;
      parsed.push({
        ...item,
        sourceId: message.id,
        sourceBody: message.body,
        sender: message.sender,
        receivedAt: message.receivedAt,
      });
    }
  }

  return { parsed, unmatched, dropped };
}

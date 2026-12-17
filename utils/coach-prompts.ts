/** Conservative input byte allowance plus the 256-token reply and framing. */
export function inputBytes(input: string): number {
  let bytes = 0;
  for (const char of input) {
    const code = char.codePointAt(0)!;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
  }
  return bytes;
}

export function coachContextReserve(input: string): number {
  return Math.max(512, inputBytes(input) + 320);
}

export function excerpt(text: string, limit: number) {
  let result = '';
  for (const char of text.trim()) {
    limit -= inputBytes(char);
    if (limit < 0) break;
    result += char;
  }
  return result;
}

/** Keep a short recap and the latest exchange when rebuilding an empty cache. */
export function resumeConversation(
  history: { role: string; text: string }[], summary: string, question: string, capacity: number,
) {
  if (!history.length) return question;
  const budget = Math.min(1000, capacity - inputBytes(question) - 384);
  if (budget < 64) return question;
  const lines: string[] = [];
  if (summary) lines.push('Summary: ' + excerpt(summary, Math.floor(budget * 0.55)));
  // If summarization is unavailable, sample earlier turns and retain the latest pair.
  const older = history.length - 2;
  const turns = !summary && older > 0
    ? [...new Set([0, Math.floor(older / 2), older - 1, older, older + 1])].map(i => history[i])
    : history.slice(-2);
  const share = Math.floor((budget - inputBytes(lines.join(''))) / turns.length) - 12;
  for (const turn of turns) {
    if (share > 0) lines.push((turn.role === 'user' ? 'User: ' : 'Assistant: ') + excerpt(turn.text, share));
  }
  return lines.length ? 'Earlier conversation:\n' + lines.join('\n') + '\n\nUser: ' + question : question;
}

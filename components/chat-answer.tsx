import { Fragment } from 'react';
import { Text } from 'react-native';
import { AppText } from '@/components/app-text';
import { fontFamilies } from '@/styles/typography';
import { colors } from '@/styles';

const strong = { fontFamily: fontFamilies.bodySemiBold, fontWeight: '600' as const };
const code = { fontFamily: 'monospace', backgroundColor: colors.neutral[100] };

function formatRows(text: string) {
  let fenced = false;
  return text.split(/\r?\n/).flatMap((line, index) => {
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      return [];
    }
    if (fenced) return [<Text key={index} style={code}>{line}</Text>];
    const heading = /^#{1,6}\s+/.test(line);
    const body = line.replace(/^#{1,6}\s+/, '').replace(/^(\s*)[-*+]\s+/, '$1•  ');
    return [<Text key={index} style={heading ? strong : undefined}>
      {body.split(/(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`)/g).map((part, i) => {
        if (!(i % 2)) return part;
        const inline = part.startsWith('`');
        return <Text key={i} style={inline ? code : strong}>{inline ? part.slice(1, -1) : part.slice(2, -2)}</Text>;
      })}
    </Text>];
  });
}

export function ChatAnswer({ text, pending }: { text: string; pending?: boolean }) {
  const rows = formatRows(text);
  return <AppText selectable={!pending} style={{ color: colors.neutral[900] }}>
    {rows.map((row, i) => <Fragment key={row.key}>{i ? '\n' : ''}{row}</Fragment>)}
  </AppText>;
}

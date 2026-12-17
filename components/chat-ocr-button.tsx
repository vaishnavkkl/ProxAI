import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { AppPressable as Pressable } from '@/components/app-pressable';
import { LogoLoader as ActivityIndicator } from '@/components/logo-loader';


import { AppText } from '@/components/app-text';
import { OcrCaptureSheet } from '@/components/ocr-capture-sheet';
import { captureChatText } from '@/services/chat-ocr';
import { paintFeedback } from '@/utils/paint-feedback';
import { useUiStore } from '@/store/ui-store';
import { borderRadius, colors, layout, spacing } from '@/styles';

/** OCR lives over chat so the mounted chat retains its model and conversation. */
export function ChatOcrButton({ disabled, onAsk, web, onWeb, apiKey, onKey }: {
  disabled: boolean; onAsk: (question: string) => void; web: boolean; onWeb: (enabled: boolean) => void;
  apiKey: string; onKey: (value: string) => void;
}) {
  const mounted = useRef(true);
  const scanning = useRef(false);
  const [reading, setReading] = useState(false);
  const [choosingSource, setChoosingSource] = useState(false);
  const [settings, setSettings] = useState(false);
  function closeMenu() {
    setChoosingSource(false);
    setSettings(false);
  }
  const [capture, setCapture] = useState<{ text: string } | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function scan(source: 'camera' | 'gallery') {
    if (disabled || scanning.current || useUiStore.getState().isProcessing) return;
    scanning.current = true;
    setReading(true);
    const ui = useUiStore.getState();
    ui.setWorkKind('scan');
    ui.setProcessing(true);
    try {
      await paintFeedback();
      const text = await captureChatText(source, () => mounted.current);
      if (text !== null && mounted.current) setCapture({ text });
    } catch (error) {
      if (mounted.current) ui.setToast({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Could not read that image.',
      });
    } finally {
      scanning.current = false;
      ui.setProcessing(false);
      if (mounted.current) setReading(false);
    }
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={reading ? 'Reading image text' : 'Add image text or web search'}
        accessibilityState={{ disabled: disabled || reading, busy: reading }}
        disabled={disabled || reading}
        onPress={() => {
          Keyboard.dismiss();
          setChoosingSource(true);
        }}
        style={[styles.button, disabled && styles.disabled]}>
        {reading ? <ActivityIndicator color={colors.primary[600]} size="small" /> :
          <Ionicons name="add-circle-outline" color={colors.primary[600]} size={26} />}
      </Pressable>
      <Modal visible={choosingSource} transparent animationType="fade" onRequestClose={closeMenu}>
        <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close tools" style={StyleSheet.absoluteFill} onPress={closeMenu} />
          <View style={styles.popup} accessibilityViewIsModal>
            <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
              <Pressable accessibilityRole="switch" accessibilityState={{ checked: web }} style={styles.row}
                onPress={() => { onWeb(!web); closeMenu(); }}>
                <Ionicons name="globe-outline" color={colors.primary[600]} size={22} />
                <AppText style={[styles.label, { flex: 1 }]}>Web search</AppText>
                <Ionicons name={web ? 'checkmark-circle' : 'ellipse-outline'} color={colors.primary[600]} size={20} />
              </Pressable>
              {(['camera', 'gallery'] as const).map(source => (
                <Pressable key={source} accessibilityRole="button" style={styles.row}
                  onPress={() => { closeMenu(); void scan(source); }}>
                  <Ionicons name={source === 'camera' ? 'camera-outline' : 'images-outline'} size={22} />
                  <AppText>OCR from {source}</AppText>
                </Pressable>
              ))}
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: settings }} style={styles.settings}
                onPress={() => setSettings(!settings)}>
                <AppText variant="caption">Search settings</AppText>
                <Ionicons name={settings ? 'chevron-up' : 'chevron-down'} size={16} />
              </Pressable>
              {settings && <>
                <AppText variant="caption">Uses Wikipedia and Google News. For broader results, enter a Brave Search API key. The key stays in memory while this screen is mounted.</AppText>
                <TextInput secureTextEntry autoCapitalize="none" autoCorrect={false} value={apiKey}
                  onChangeText={value => onKey(value.trim())} placeholder="Brave Search API key (optional)"
                  accessibilityLabel="Brave Search API key" style={styles.row} />
              </>}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      {capture ? <OcrCaptureSheet
        visible
        uri={null}
        text={capture.text}
        onClose={() => setCapture(null)}
        onAsk={(question) => {
          setCapture(null);
          onAsk(question);
        }}
      /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(15,23,42,0.28)' },
  popup: { width: '85%', maxWidth: 310, maxHeight: '80%', borderRadius: 20, backgroundColor: colors.neutral[0],
    paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, elevation: 8, boxShadow: '0 8px 30px rgba(0,0,0,0.15)' },
  settings: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.neutral[200] },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 52, gap: spacing.md },
  button: {
    minWidth: layout.touchTarget,
    minHeight: layout.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.xs,
  },
  disabled: { opacity: 0.45 },
  label: { color: colors.primary[600] },
});

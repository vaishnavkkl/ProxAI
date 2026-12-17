import Ionicons from '@expo/vector-icons/Ionicons';
import { paintFeedback } from '@/utils/paint-feedback';
import { isModelTimeout } from '@/services/model-deadline';
import { useFocusEffect, useIsFocused, useNavigation } from 'expo-router';
import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { ChatAnswer } from '@/components/chat-answer';
import { newsQuestion, searchWeb, type NewsItem } from '@/services/chat-news';
import { readArticle } from '@/services/chat-article';
import { Alert, FlatList, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { AppPressable as Pressable } from '@/components/app-pressable';
import { LogoLoader as ActivityIndicator } from '@/components/logo-loader';
import { ChatContextUsage, ChatTokenSpeed } from '@/components/chat-metrics';

import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppBottomSheet } from '@/components/app-bottom-sheet';
import { AppDialog } from '@/components/app-dialog';
import { AppText } from '@/components/app-text';
import { CoachTyping } from '@/components/coach-typing';
import { ChatOcrButton } from '@/components/chat-ocr-button';
import { ModelRamCaption } from '@/components/model-ram-caption';
import { ScreenBack } from '@/components/screen-back';
import { useKeyboardInset } from '@/hooks/use-keyboard-inset';
import {
    askCoach,
    downloadSelectedModel,
    getModelAvailability,
    getModelRamState,
    interruptCoach,
    loadCoachSession,
    switchOnDeviceModel,
    unloadCoachSession,
} from '@/services/llm-service';
import { getCatalogModel, resolveModelSources, type ModelId } from '@/services/model-catalog';
import { useModelDownloadStore } from '@/store/model-download-store';
import { chatModelsForOcr } from '@/services/ocr-chat-model';
import { hasCachedSources } from '@/services/model-storage';
import { useCoachStore, type CoachBubble } from '@/store/coach-store';
import { useSettingsStore } from '@/store/settings-store';
import { useUiStore } from '@/store/ui-store';
import { borderRadius, colors, gradients, layout, spacing } from '@/styles';
import { formatCoachTime } from '@/utils/coach-pin';
import { chatSuggestions, latestSuggestionContext } from '@/utils/chat-suggestions';
import { bottomSafeInset } from '@/utils/safe-area';

function keyExtractor(id: string) {
  return id;
}

function ReplyProgress({ item }: { item: CoachBubble }) {
  const [expanded, setExpanded] = useState(false);
  const label = item.pending ? (item.text ? 'Writing' : 'Thinking')
    : `Response details · ${((item.elapsedMs ?? 0) / 1000).toFixed(1)}s`;
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
        accessibilityLabel={label} onPress={() => setExpanded(value => !value)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 }}>
        {item.pending ? <ActivityIndicator size="small" color={colors.primary[500]} />
          : <Ionicons name="sparkles-outline" size={16} color={colors.primary[600]} />}
        <AppText variant="labelSmall" style={{ color: colors.primary[600] }}>{label}</AppText>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={15} color={colors.neutral[600]} />
      </Pressable>
      {expanded && <View accessibilityLiveRegion="polite" style={{ paddingBottom: spacing.md, gap: spacing.xs }}>
        {item.steps?.map((step, i) => (
          <AppText key={i} variant="caption" style={{ color: colors.neutral[700] }}>{i + 1}. {step}</AppText>
        ))}
      </View>}
    </View>
  );
}

type ReplyAction = (item: CoachBubble, action: 'retry' | 'continue' | 'summarize', source?: NewsItem) => void;
const ReplyActions = createContext<ReplyAction | null>(null);

const CoachBubbleRow = memo(function CoachBubbleRow({ item }: { item: CoachBubble }) {
  const act = useContext(ReplyActions);
  const latest = useCoachStore(s => s.messages.at(-1)?.id === item.id);
  const pinned = useCoachStore((s) => s.pins.some((pin) => pin.messageId === item.id));
  const togglePin = useCoachStore((s) => s.togglePin);
  const setToast = useUiStore((s) => s.setToast);
  const user = item.role === 'user';
  const when = formatCoachTime(item.at);

  return (
    <View style={user ? styles.userWrap : styles.botWrap}>
      {!user && item.steps?.length ? <ReplyProgress item={item} /> : null}
      {user ? <AppText selectable={!item.pending} style={styles.userText}>{item.text}</AppText>
        : item.text ? <ChatAnswer text={item.text} pending={item.pending} /> : null}
      {item.sources?.map((source, index) => (
        <Pressable key={source.url} accessibilityRole="button" disabled={!act} style={{ paddingVertical: spacing.sm }}
          onPress={() => act?.(item, 'summarize', source)}>
          <AppText variant="caption" style={{ color: colors.primary[600] }}>[{index + 1}] {source.date || source.url.split('/')[2]} - {source.title}  ·  Summarize</AppText>
        </Pressable>
      ))}
      {!user && !item.pending && latest && (
        <Pressable accessibilityRole="button" disabled={!act} onPress={() => act?.(item, 'continue')} style={styles.chip}>
          <AppText variant="labelSmall">{item.truncated ? 'Continue response' : 'Continue'}</AppText>
        </Pressable>
      )}
      {item.pending ? null : user ? (
        when ? <AppText style={styles.userTime} variant="caption">{when}</AppText> : null
      ) : (
        <View style={styles.meta}>
          {when ? <AppText style={styles.botTime} variant="caption">{when}</AppText> : <View style={styles.metaGrow} />}
          <Pressable accessibilityRole="button" accessibilityLabel="Copy response" style={styles.pinBtn}
            onPress={() => void Clipboard.setStringAsync(item.text).then(() => setToast({ kind: 'success', message: 'Response copied.' }))
              .catch(() => setToast({ kind: 'error', message: 'Could not copy the response.' }))}>
            <Ionicons name="copy-outline" color={colors.neutral[600]} size={18} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Retry response" style={styles.pinBtn}
            disabled={!act} onPress={() => act?.(item, 'retry')}>
            <Ionicons name="refresh-outline" color={colors.neutral[600]} size={19} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={pinned ? 'Unpin from Home' : 'Pin a short summary to Home'}
            hitSlop={8}
            onPress={() => {
              void togglePin(item).then(() => {
                setToast({
                  kind: pinned ? 'info' : 'success',
                  message: pinned ? 'Removed from Home highlights' : 'Pinned a short summary on Home',
                });
              });
            }}
            style={styles.pinBtn}>
            <Ionicons
              color={pinned ? colors.primary[500] : colors.neutral[600]}
              name={pinned ? 'bookmark' : 'bookmark-outline'}
              size={16}
            />
          </Pressable>
        </View>
      )}
    </View>
  );
});

const ThreadItem = memo(function ThreadItem({ id, index }: { id: string; index: number }) {
  const message = useCoachStore(state => state.messages[index]);
  return message?.id === id ? <CoachBubbleRow item={message} /> : null;
});

function renderBubble({ item, index }: { item: string; index: number }) {
  return <ThreadItem id={item} index={index} />;
}


const CoachThread = memo(function CoachThread({ switching, switchLabel }: { switching: boolean; switchLabel: string }) {
  const listRef = useRef<FlatList<string>>(null);
  const followEnd = useRef(true);
  const dragging = useRef(false);
  const [showLatest, setShowLatest] = useState(false);
  const messageIds = useCoachStore(s => s.messageIds);
  const latestUserId = useCoachStore(({ messages }) =>
    messages.at(-1)?.role === 'user' ? messages.at(-1)?.id : messages.at(-2)?.id);
  const scrollFrame = useRef<number | null>(null);
  const followContent = useCallback(() => {
    if (!followEnd.current || scrollFrame.current !== null) return;
    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = null;
      if (followEnd.current) listRef.current?.scrollToEnd({ animated: false });
    });
  }, []);
  useEffect(() => () => {
    if (scrollFrame.current !== null) cancelAnimationFrame(scrollFrame.current);
    scrollFrame.current = null;
  }, []);
  const jumpToEnd = useCallback(() => {
    dragging.current = false;
    followEnd.current = true;
    setShowLatest(false);
    listRef.current?.scrollToEnd({ animated: false });
  }, []);
  useEffect(() => {
    const frame = requestAnimationFrame(jumpToEnd);
    return () => cancelAnimationFrame(frame);
  }, [latestUserId, jumpToEnd]);
  return (
      <View style={styles.flex}>
        <FlatList
          ListEmptyComponent={
            <View style={styles.emptyCard}>
              <AppText variant="h4">Ask anything</AppText>
              <AppText style={styles.empty} variant="bodyRegular">
                Ask a question, write something, or explore an idea. Pin a reply to keep a summary on Home.
              </AppText>
            </View>
          }
          ListFooterComponent={switching ? <CoachTyping label={switchLabel} /> : null}
          contentContainerStyle={styles.thread}
          data={messageIds}
          keyExtractor={keyExtractor}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          onContentSizeChange={followContent}
          onLayout={followContent}
          onScrollBeginDrag={() => { dragging.current = true; followEnd.current = false; }}
          onScrollEndDrag={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
            dragging.current = false;
            followEnd.current = contentSize.height - layoutMeasurement.height - contentOffset.y < 48;
            setShowLatest(!followEnd.current);
          }}
          onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
            if (!dragging.current && !followEnd.current && contentSize.height - layoutMeasurement.height - contentOffset.y < 24) {
              followEnd.current = true;
              setShowLatest(false);
            }
          }}
          scrollEventThrottle={32}
          initialNumToRender={12}
          maxToRenderPerBatch={6}
          windowSize={7}
          ref={listRef}
          renderItem={renderBubble}
          style={styles.flex}
        />
        {showLatest && <Pressable accessibilityRole="button" accessibilityLabel="Jump to latest message"
          onPress={jumpToEnd} style={{ position: 'absolute', bottom: spacing.md, alignSelf: 'center',
            backgroundColor: colors.primary[600], padding: spacing.md, borderRadius: 24 }}>
          <Ionicons name="arrow-down" color={colors.neutral[0]} size={20} />
        </Pressable>}
      </View>
  );
});

export function Coach({ tab = false }: { tab?: boolean }) {
  const isFocused = useIsFocused();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const released = useRef(false);
  const searchController = useRef<AbortController | null>(null);
  const replyStopped = useRef(false);
  const leaveAction = useRef<{ type: string } | null>(null);
  const suggestionContext = useCoachStore((s) => latestSuggestionContext(s.messages));
  const busy = useCoachStore((s) => s.busy);
  const append = useCoachStore((s) => s.append);
  const patch = useCoachStore((s) => s.patch);
  const setBusy = useCoachStore((s) => s.setBusy);
  const setStatus = useCoachStore((s) => s.setStatus);
  const pendingAsk = useCoachStore((s) => s.pendingAsk);
  const setPendingAsk = useCoachStore((s) => s.setPendingAsk);
  const startNewChat = useCoachStore((s) => s.startNewChat);
  const setToast = useUiStore((s) => s.setToast);
  const isProcessing = useUiStore((s) => s.isProcessing);
  const modelInRam = useUiStore((s) => s.modelInRam);
  const modelId = useSettingsStore((s) => s.modelId);
  const ocrLanguage = useSettingsStore((s) => s.ocrLanguage);
  const chatModels = chatModelsForOcr(ocrLanguage);
  const customModelUrl = useSettingsStore((s) => s.customModelUrl);
  const customTokenizerUrl = useSettingsStore((s) => s.customTokenizerUrl);
  const customTokenizerConfigUrl = useSettingsStore((s) => s.customTokenizerConfigUrl);
  const setModelId = useSettingsStore((s) => s.setModelId);
  const [draft, setDraft] = useState('');
  const [web, setWeb] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [focused, setFocused] = useState(false);
  const [picking, setPicking] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [switchLabel, setSwitchLabel] = useState('');
  const [loadingModel, setLoadingModel] = useState(true);
  const [loadLabel, setLoadLabel] = useState('Loading model…');
  const [loadError, setLoadError] = useState('');
  const [dialog, setDialog] = useState<'leave' | 'new' | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [stopping, setStopping] = useState(false);

  const catalog = getCatalogModel(modelId);
  const downloading = useModelDownloadStore((state) => state.kind !== null);
  const chatActive = useRef(false);
  const needsDownload = !!loadError && !hasCachedSources(resolveModelSources({
    modelId, customModelUrl, customTokenizerUrl, customTokenizerConfigUrl,
  }));
  const actionLabel = needsDownload ? `Download · ${catalog.sizeHint}` : 'Retry loading model';
  const prompts = useMemo(() => chatSuggestions(suggestionContext), [suggestionContext]);
  const blocked = !isFocused || busy || isProcessing || switching || leaving || loadingModel || !!loadError;
  const canSend = !blocked && draft.trim().length > 0;
  const composerPad = keyboard > 0 || tab ? spacing.sm : bottomSafeInset(insets.bottom) + spacing.sm;

  useFocusEffect(useCallback(() => {
    setLoadingModel(true);
    setLoadError('');
    let active = true;
    let acquired = false;
    released.current = false;
    chatActive.current = true;
    useUiStore.getState().setModelInRam(getModelRamState().loaded);
    // Acquire immediately, before pending OCR asks or manual sends can run.
    void paintFeedback().then(() => {
      if (!active) return;
      acquired = true;
      return loadCoachSession((_progress, label) => {
      if (active && !released.current) setLoadLabel(label);
      });
    })
    .then(async () => {
      if (!active) return;
      if (!getModelRamState().loaded) {
        const availability = await getModelAvailability();
        throw new Error(availability.reason || 'Could not load the selected model.');
      }
    })
    .catch((error: unknown) => {
      if (active && !released.current) {
        setLoadError(error instanceof Error ? error.message : 'Could not load the selected model.');
      }
    })
    .finally(() => {
      useUiStore.getState().setModelInRam(getModelRamState().loaded);
      if (active && !released.current) setLoadingModel(false);
    });
    return () => {
      active = false;
      chatActive.current = false;
      searchController.current?.abort();
      setLoadingModel(true);
      if (released.current || !acquired) {
        return;
      }
      interruptCoach();
      void unloadCoachSession().catch(() => undefined).finally(() => {
        useUiStore.getState().setModelInRam(getModelRamState().loaded);
      });
    };
  }, []));

  useEffect(() => {
    if (tab) return;
    const stop = navigation.addListener('beforeRemove', (event) => {
      if (released.current) {
        return;
      }
      event.preventDefault();
      leaveAction.current = event.data.action;
      setDialog('leave');
    });
    return stop;
  }, [navigation, tab]);

  useEffect(() => {
    if (!pendingAsk || blocked) {
      return;
    }
    const question = pendingAsk;
    setPendingAsk(null);
    void send(question);
  }, [pendingAsk, blocked]);


  function closeDialog() {
    setDialog(null);
  }

  function confirmLeave() {
    if (released.current) {
      return;
    }
    released.current = true;
    setDialog(null);
    setLeaving(true);
    interruptCoach();
    setWeb(false);
    startNewChat();
    setDraft('');
    // Release the session through the inference queue without blocking navigation.
    void unloadCoachSession().catch(() => undefined).finally(() => {
      useUiStore.getState().setModelInRam(getModelRamState().loaded);
    });
    const action = leaveAction.current;
    leaveAction.current = null;
    if (action) {
      navigation.dispatch(action);
      return;
    }
    navigation.goBack();
  }

  function confirmNewChat() {
    setDialog(null);
    interruptCoach();
    setWeb(false);
    startNewChat();
    setDraft('');
    setToast({ kind: 'info', message: 'New chat. Earlier messages stay off this thread.' });
  }

  function openPicker() {
    setPicking(true);
  }

  async function chooseModel(id: ModelId, download = false) {
    if (useModelDownloadStore.getState().kind) return;
    if (busy || isProcessing || switching || loadingModel || leaving) {
      setToast({ kind: 'info', message: 'Wait for the current reply to finish before switching models.' });
      return;
    }
    if (id === modelId && modelInRam && !loadError) {
      setPicking(false);
      return;
    }
    const onDisk = hasCachedSources(
      resolveModelSources({
        modelId: id,
        customModelUrl,
        customTokenizerUrl,
        customTokenizerConfigUrl,
      }),
    );
    if (!onDisk && !download) {
      setModelId(id);
      setPicking(false);
      setLoadError(`${getCatalogModel(id).label} is ready to download.`);
      return;
    }
    setPicking(false);
    setSwitching(true);
    setSwitchLabel(onDisk ? 'Loading model…' : 'Starting download…');
    setModelId(id);
    try {
      await paintFeedback();
      if (!onDisk) {
        await downloadSelectedModel((_progress, label) => setSwitchLabel(label));
        if (!chatActive.current || released.current || useSettingsStore.getState().modelId !== id) return;
      }
      await switchOnDeviceModel((_progress, label) => {
        setSwitchLabel(label);
      });
      setLoadError('');
      useUiStore.getState().setModelInRam(getModelRamState().loaded);
      setToast({
        kind: 'success',
        message: `${getCatalogModel(id).label} is loaded on this phone.`,
      });
    } catch (error) {
      const message = error instanceof Error && error.message === 'stopped'
        ? 'Download stopped. Tap Download to try again.'
        : error instanceof Error ? error.message : 'Could not switch models.';
      setLoadError(message === 'unavailable' ? 'Needs the Android development build.' : message);
      setToast({
        kind: 'error',
        message: message === 'unavailable' ? 'Needs the Android development build.' : message,
      });
    } finally {
      setSwitching(false);
      setSwitchLabel('');
      useUiStore.getState().setModelInRam(getModelRamState().loaded);
    }
  }

  function sendDraft(text: string) {
    if (!web) return void send(text);
    const query = text.trim();
    if (query.length > 600) return Alert.alert('Web search', 'Shorten the search query to 600 characters.');
    Alert.alert('Search the web?', 'Send this query to ' + (apiKey ? 'Brave Search' : 'Wikipedia and Google News') + '?\n\n' + query, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Search', onPress: () => void send(query, true) },
    ]);
  }

  async function send(text: string, online = false, previous?: CoachBubble, continuing = false, article = previous?.article) {
    const question = text.trim();
    if (!question || useCoachStore.getState().busy || loadingModel || loadError || leaving) {
      return;
    }
    if (isProcessing) {
      setToast({ kind: 'info', message: 'Wait for Refresh to finish, then ask again.' });
      return;
    }
    if (switching) {
      setToast({ kind: 'info', message: 'Wait for the model switch to finish.' });
      return;
    }

    const epoch = useCoachStore.getState().epoch;
    replyStopped.current = false;
    setStopping(false);
    const messages = useCoachStore.getState().messages;
    const index = previous ? messages.findIndex(m => m.id === previous.id) : -1;
    const reuse = previous && index === messages.length - 1;
    const prior = previous && !continuing ? messages.slice(0, index - 1) : messages;
    const prefix = continuing && previous ? previous.text.trimEnd() + '\n' : '';
    const userId = reuse ? messages[index - 1].id : append('user', question, true).id;
    const assistantId = reuse ? previous.id : append('assistant', '', true, article).id;
    if (reuse) useCoachStore.getState().resume(assistantId, prefix);
    if (!previous && !article) { setDraft(''); setWeb(false); }
    setBusy(true);
    setStatus(`Using ${catalog.label} on this device`);
    if (prior.length) setStatus('Preparing conversation context');

    // Let the pending bubble/loading indicator render before reading context.
    await paintFeedback();
    if (useCoachStore.getState().epoch !== epoch) return;

    let sources: NewsItem[] | undefined = previous?.sources;
    let limited = false;

    try {
      if (useCoachStore.getState().epoch !== epoch) {
        return;
      }
      const availability = await getModelAvailability();
      const ready = availability.status === 'available';
      let articlePrompt: string | undefined;
      if ((online || (article && !continuing)) && ready) {
        setStatus(article ? 'Reading article...' : 'Searching the web…');
        const controller = new AbortController();
        searchController.current = controller;
        const timer = setTimeout(() => controller.abort(), article ? 24000 : 12000);
        try {
          if (replyStopped.current || !chatActive.current) throw new Error();
          if (article) {
            articlePrompt = await readArticle(article, controller.signal);
            if (useCoachStore.getState().epoch === epoch) setStatus('Summarizing article excerpts...');
          } else {
            sources = await searchWeb(question, controller.signal, apiKey);
            if (!sources.length) throw new Error('No search results. Try different keywords.');
            if (useCoachStore.getState().epoch === epoch) setStatus(`Found ${sources.length} search results`);
          }
        } catch (error) {
          throw error instanceof Error && error.message ? error : new Error('Web search failed.');
        } finally {
          clearTimeout(timer);
          searchController.current = null;
        }
      }
      if (useCoachStore.getState().epoch !== epoch) return;
      if (replyStopped.current || !chatActive.current) throw new Error('Response stopped.');
      const reply = ready
        ? await askCoach(
            continuing ? 'Continue your last answer exactly where it stopped. Do not repeat previous sections. Original request: ' +
              question.slice(0, 220) + '\nLast lines: ' + prefix.slice(-320)
              : articlePrompt ?? (sources ? newsQuestion(question, sources) : question),
            (_progress, label) => {
              if (useCoachStore.getState().epoch === epoch) {
                setStatus(label);
              }
            },
            articlePrompt ? [] : prior,
            (streamed) => {
              if (useCoachStore.getState().epoch !== epoch) {
                return;
              }
              patch(assistantId, prefix + streamed, sources);
            },
            { retry: !!articlePrompt || (!!previous && !continuing), onLimit: () => { limited = true; } },
          )
        : '';
      if (useCoachStore.getState().epoch !== epoch) {
        return;
      }
      const shown = replyStopped.current && !reply.trim()
        ? 'Response stopped.'
        : reply.trim() || (ready ? 'Please retry or choose another model.' : availability.reason);
      setStatus(replyStopped.current ? 'Stopped' : ready ? 'Response ready' : 'Model unavailable');
      patch(assistantId, prefix && !reply.trim() ? prefix.trimEnd() : prefix + shown, sources);
      if (limited || replyStopped.current) useCoachStore.getState().markTruncated(assistantId);
    } catch (error) {
      if (useCoachStore.getState().epoch !== epoch) {
        return;
      }
      const reason = error instanceof Error ? error.message : 'Could not run the on-device model.';
      const text = isModelTimeout(error) ? reason : replyStopped.current ? 'Response stopped.' : reason;
      setStatus(replyStopped.current ? 'Stopped' : 'Could not finish the response');
      const partial = useCoachStore.getState().messages.at(-1)?.text || previous?.text;
      patch(assistantId, partial || text, sources);
      if (partial) {
        useCoachStore.getState().markTruncated(assistantId);
        setToast({ kind: 'info', message: text });
      }
    } finally {
      if (useCoachStore.getState().epoch === epoch) {
        useCoachStore.getState().finish(userId);
        useCoachStore.getState().finish(assistantId);
        setStopping(false);
        setBusy(false);
        setStatus('');
      }
      useUiStore.getState().setModelInRam(getModelRamState().loaded);
    }
  }

  // Keep the context callback stable while the composer changes.
  const sendRef = useRef(send);
  useLayoutEffect(() => { sendRef.current = send; });
  const handleReply = useCallback<ReplyAction>((item, action, source) => {
    if (action === 'summarize' && source) {
      void sendRef.current('Summarize this article: ' + source.title, false, undefined, false, source);
      return;
    }
    const { messages, messageIds } = useCoachStore.getState();
    const original = messages[messageIds.indexOf(item.id) - 1];
    if (original?.role === 'user') void sendRef.current(original.text, false, item, action === 'continue');
  }, []);

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <View style={styles.bar}>
        {!tab && <ScreenBack accessibilityLabel="Go back" />}
        <Pressable
          accessibilityHint="Choose a saved model or download a new one"
          accessibilityLabel={`${catalog.label}. ${modelInRam && !loadError ? 'Loaded in RAM' : 'Not loaded'}. Tap to switch`}
          accessibilityRole="button"
          disabled={downloading || switching || loadingModel || leaving}
          onPress={openPicker}
          style={styles.titleCopy}>
          <View style={styles.titleRow}>
            <View style={[styles.live, modelInRam && !loadError ? styles.liveOn : styles.liveOff]} />
            <AppText numberOfLines={1} variant="h3">
              {catalog.label}
            </AppText>
          </View>
          {catalog.malayalam ? (
            <AppText style={styles.modelOff} variant="caption">
              Malayalam supported
            </AppText>
          ) : null}
          {loadingModel ? (
            <AppText style={styles.loadingLabel} variant="caption">{loadLabel}</AppText>
          ) : switching ? (
            <AppText style={styles.modelOff} variant="caption">
              {switchLabel || 'Unloading the previous model…'}
            </AppText>
          ) : (
            <ModelRamCaption loadBytes={catalog.modelBytes} loaded={modelInRam && !loadError} paused={busy || switching} />
          )}
        </Pressable>
        <ChatTokenSpeed />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Start a new chat"
          disabled={leaving}
          onPress={() => {
            setDialog('new');
          }}
          style={styles.newChat}>
          <Ionicons color={colors.neutral[0]} name="add" size={22} />
        </Pressable>
      </View>

      {picking ? <AppBottomSheet
        accessibilityLabel="Close on-device models"
        onClose={() => {
          setPicking(false);
        }}
        title="Chat models"
        visible={picking}>
        <AppText variant="bodyRegular">Choose a saved model to load it, or select a new one to review its download size.</AppText>
        {chatModels.filter((item) => item.id !== 'custom' || resolveModelSources({
          modelId: item.id, customModelUrl, customTokenizerUrl, customTokenizerConfigUrl,
        })).map((item) => {
            const active = item.id === modelId;
            const onDisk = hasCachedSources(
              resolveModelSources({
                modelId: item.id,
                customModelUrl,
                customTokenizerUrl,
                customTokenizerConfigUrl,
              }),
            );
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: active, disabled: switching }}
                disabled={switching}
                key={item.id}
                onPress={() => {
                  void chooseModel(item.id);
                }}
                style={[styles.modelRow, active ? styles.modelRowOn : undefined]}>
                <View style={styles.modelCopy}>
                  <AppText variant="labelRegular">{item.label}</AppText>
                  {item.malayalam ? (
                    <AppText variant="caption">Malayalam supported</AppText>
                  ) : null}
                  <AppText variant="caption">
                    {onDisk ? `On this phone · ${item.sizeHint}` : `Not downloaded · ${item.sizeHint}`}
                  </AppText>
                </View>
                {active ? (
                  <View style={[styles.live, modelInRam && !loadError && onDisk ? styles.liveOn : styles.liveOff]} />
                ) : onDisk ? (
                  <Ionicons color={colors.primary[600]} name="phone-portrait-outline" size={18} />
                ) : (
                  <Ionicons color={colors.neutral[400]} name="cloud-download-outline" size={18} />
                )}
              </Pressable>
            );
          })}
      </AppBottomSheet> : null}

      <View style={[styles.flex, { paddingBottom: keyboard }]}>
        <ReplyActions.Provider value={blocked ? null : handleReply}>
          <CoachThread switching={switching || loadingModel} switchLabel={loadingModel ? loadLabel : switchLabel} />
        </ReplyActions.Provider>

        {loadError && !switching ? (
          <View style={styles.loadError}>
            <AppText accessibilityRole="alert" style={styles.modelOff} variant="bodySmall">{loadError}</AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={actionLabel}
              disabled={downloading || busy || isProcessing || loadingModel || leaving}
              onPress={() => void chooseModel(modelId, needsDownload)}
              style={styles.chip}>
              <AppText variant="labelSmall">{downloading ? 'Download in progress…' : actionLabel}</AppText>
            </Pressable>
          </View>
        ) : null}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.chipsViewport} contentContainerStyle={styles.chips}>
          {web && <Pressable accessibilityRole="button" accessibilityLabel="Remove web search" onPress={() => setWeb(false)} style={styles.chip}>
            <AppText variant="labelSmall">Web search on (remove)</AppText>
          </Pressable>}
          {prompts.map((prompt) => (
            <Pressable
              accessibilityRole="button"
              disabled={blocked}
              key={prompt}
              onPress={() => {
                sendDraft(prompt);
              }}
              style={[styles.chip, blocked ? styles.chipOff : undefined]}>
              <AppText style={blocked ? styles.chipLabelOff : undefined} variant="labelSmall">
                {prompt}
              </AppText>
            </Pressable>
          ))}
        </ScrollView>

        <ChatContextUsage />
        <View style={[styles.composer, focused ? styles.composerOn : undefined, { marginBottom: composerPad }]}>
          <ChatOcrButton disabled={blocked} onAsk={setPendingAsk} web={web} onWeb={setWeb} apiKey={apiKey} onKey={setApiKey} />
          <TextInput
            accessibilityLabel="Ask the assistant"
            editable={!switching && !isProcessing && !leaving}
            multiline
            onBlur={() => {
              setFocused(false);
            }}
            onChangeText={setDraft}
            onFocus={() => {
              setFocused(true);
            }}
            placeholder={busy ? 'Writing…' : 'Message'}
            placeholderTextColor={colors.neutral[500]}
            style={styles.input}
            value={draft}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={loadingModel ? 'Loading model' : stopping ? 'Stopping response' : busy ? 'Stop writing' : 'Send message'}
            disabled={stopping || (!busy && !canSend)}
            onPress={() => {
              if (busy) {
                setStopping(true);
                replyStopped.current = true;
                searchController.current?.abort();
                interruptCoach();
                return;
              }
              sendDraft(draft);
            }}
            style={[styles.send, busy ? styles.sendStop : canSend ? styles.sendOn : styles.sendOff]}>
            {stopping ? <ActivityIndicator color={colors.neutral[0]} size="small" /> : busy ? (
              <Ionicons color={colors.neutral[0]} name="stop" size={16} />
            ) : switching || loadingModel ? (
              <ActivityIndicator color={colors.neutral[0]} size="small" />
            ) : (
              <Ionicons color={colors.neutral[0]} name="arrow-up" size={18} />
            )}
          </Pressable>
        </View>
      </View>
      <AppDialog
        visible={dialog === 'leave'}
        title="Leave chat?"
        message="This ends the session. The model leaves RAM, this thread is cleared, and the next time you open chat it starts fresh. Only one chat and one model can be in memory."
        onClose={closeDialog}
        actions={[
          {
            label: 'Stay',
            tone: 'secondary',
            onPress: () => {
              leaveAction.current = null;
            },
          },
          { label: 'Leave', tone: 'primary', onPress: () => void confirmLeave() },
        ]}
      />
      <AppDialog
        visible={dialog === 'new'}
        title="Start a new chat?"
        message="This clears the current thread. The model stays in RAM until you leave chat."
        onClose={closeDialog}
        actions={[
          { label: 'Cancel', tone: 'secondary', onPress: () => undefined },
          { label: 'Start new chat', tone: 'primary', onPress: confirmNewChat },
        ]}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.neutral[50],
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.sm,
  },
  titleCopy: {
    flex: 1,
    gap: 2,
    minWidth: 0,
    minHeight: layout.touchTarget,
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minWidth: 0,
  },
  live: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  liveOn: {
    backgroundColor: colors.semantic.success,
  },
  liveOff: {
    backgroundColor: colors.semantic.danger,
  },
  modelOn: {
    color: colors.semantic.successDark,
  },
  modelOff: {
    color: colors.semantic.dangerDark,
  },
  loadingLabel: {
    color: colors.primary[600],
  },
  loadError: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  newChat: {
    width: layout.touchTarget,
    height: layout.touchTarget,
    borderRadius: borderRadius.md,
    backgroundColor: colors.primary[500],
    experimental_backgroundImage: gradients.action,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: {
    flex: 1,
  },
  thread: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  emptyCard: {
    gap: spacing.sm,
  },
  empty: {
    color: colors.neutral[600],
  },
  userWrap: {
    alignSelf: 'flex-end',
    maxWidth: '78%',
    backgroundColor: colors.primary[500],
    borderRadius: borderRadius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: 2,
  },
  botWrap: {
    alignSelf: 'flex-start',
    maxWidth: '86%',
    backgroundColor: colors.neutral[0],
    borderWidth: 1,
    borderColor: colors.neutral[200],
    borderRadius: borderRadius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  userText: {
    color: colors.neutral[0],
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  metaGrow: {
    flex: 1,
  },
  userTime: {
    color: colors.primary[100],
    textAlign: 'right',
  },
  botTime: {
    flex: 1,
    color: colors.neutral[500],
  },
  pinBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipsViewport: {
    flexGrow: 0,
    flexShrink: 0,
  },
  chips: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  chip: {
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.neutral[400],
    backgroundColor: colors.neutral[0],
    justifyContent: 'center',
  },
  chipOff: {
    backgroundColor: colors.neutral[100],
    borderColor: colors.neutral[200],
  },
  chipLabelOff: {
    color: colors.neutral[400],
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
    paddingVertical: spacing.xs,
    minHeight: 52,
    borderWidth: 1,
    borderColor: colors.neutral[400],
    borderRadius: borderRadius.xl,
    backgroundColor: colors.neutral[0],
  },
  composerOn: {
    borderColor: colors.primary[500],
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 120,
    color: colors.neutral[900],
    fontSize: 16,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  send: {
    width: layout.touchTarget,
    height: layout.touchTarget,
    borderRadius: borderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendOn: {
    backgroundColor: colors.primary[500],
    experimental_backgroundImage: gradients.action,
  },
  sendStop: {
    backgroundColor: colors.neutral[900],
  },
  sendOff: {
    backgroundColor: colors.neutral[400],
  },
  modelRow: {
    minHeight: 48,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.neutral[200],
    backgroundColor: colors.neutral[0],
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  modelRowOn: {
    borderColor: colors.primary[500],
    backgroundColor: colors.primary[50],
  },
  modelCopy: {
    flex: 1,
    gap: spacing.xs,
  },
});

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, PanResponder, Platform, TextInput, View, type TextInputInstance } from 'react-native';
import { useIsFocused } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { MESSAGE_MAX_CHARS } from '@pigeon/shared';
import { chats, messages as letters, useDraft, type ChatMessage, type OutgoingMessage } from '../data';
import { useErrorText, useI18n } from '../i18n';
import { messagePreview } from '../message-preview';
import { fonts, makeStyles, useTheme } from '../theme';
import {
  haptic, IconButton, MAX_VOICE_MS, Menu, Press, Segmented, Txt, useBackCloses, useEscape, useHardwareBack, useToast, useVoicePermission, useWide, VoiceRecorder,
  type VoiceRecorderHandle, type VoiceRecording,
} from '../ui';
import { pickFiles, pickPhotos, takePhoto, type Picked } from './attachments';
import { AttachmentPreview, PollSheet, PostcardSheet, useDroppedFiles } from './composer-parts';
import { EmojiPicker } from './EmojiPicker';
import { TOUCH } from './pointer';
import { useRoom, type Anchor } from './room';
import { ALBUM_MAX } from './rows';
import { StickerPicker } from './StickerPicker';
import { COUNT_FROM, deleteBefore, insertAt, mentionedIds, mentionQuery, plainText, splitMessage } from './text';

const WEB = Platform.OS === 'web';
const MAX_HEIGHT = 140;
/** A longer text leaves as several messages; past this many it is surely a mistake, and it stays in the field. */
const MAX_PARTS = 10;
const LOCK_AT = -64;
const CANCEL_AT = -84;

export type ComposerProps = {
  title: string;
  /** Screen on top: only then do pasted and dropped files belong here. */
  active: boolean;
  editing: ChatMessage | null;
  replying: ChatMessage | null;
  onEndEdit: () => void;
  /** The new text did not arrive: back to editing, with what was written. */
  onEditAgain: (message: ChatMessage) => void;
  onCancelReply: () => void;
  /** Started now, not kept with the draft: Back cancels only this one. */
  replyIsNew: boolean;
  /** Arrow up in an empty field. */
  onEditLast: () => void;
  /** After every message that left, to scroll down and let the pigeon show off. */
  onSent: (message: OutgoingMessage) => void;
  /** Why a postcard cannot leave now, or null. */
  postcardBlock: string | null;
};

export function Composer({ title, active, editing, replying, replyIsNew, onEndEdit, onEditAgain, onCancelReply, onEditLast, onSent, postcardBlock }: ComposerProps) {
  const { chatId, members, isGroup, myId, pigeonName } = useRoom();
  const { t } = useI18n();
  const { colors, scheme } = useTheme();
  const styles = useStyles();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const wide = useWide();
  const input = useRef<TextInputInstance>(null);
  const [draft, setDraft] = useDraft(chatId);
  // Editing has its own text, so the draft is still there afterwards.
  const [editText, setEditText] = useState('');
  const unsaved = useRef<{ id: number; text: string } | null>(null);
  const text = editing ? editText : draft.text;
  const selection = useRef({ start: 0, end: 0 });
  const [cursor, setCursor] = useState(0);
  const [focused, setFocused] = useState(false);
  const [panel, setPanel] = useState<'emoji' | 'stickers' | null>(null);
  const [attach, setAttach] = useState<{ at: Anchor } | null>(null);
  const [files, setFiles] = useState<Picked[]>([]);
  const [sheet, setSheet] = useState<'poll' | 'postcard' | null>(null);
  const [picked, setPicked] = useState(0);
  const people = useMemo(() => members.filter((m) => m.id !== myId), [members, myId]);

  const write = (next: string) => {
    if (editing) setEditText(next);
    else {
      setDraft({ text: next, replyToId: draft.replyToId });
      if (next) chats.typing(chatId);
      else chats.stopTyping(chatId);
    }
  };
  /** Changes the text from outside the field and leaves the cursor in the right place. */
  const put = ({ text: next, cursor: at }: { text: string; cursor: number }, focus = true) => {
    write(next);
    selection.current = { start: at, end: at };
    setCursor(at);
    requestAnimationFrame(() => {
      const field = input.current as unknown as { setSelectionRange?: (a: number, b: number) => void; setSelection?: (a: number, b: number) => void; focus: () => void } | null;
      if (focus) field?.focus();
      if (field?.setSelectionRange) field.setSelectionRange(at, at);
      else field?.setSelection?.(at, at);
    });
  };

  // --- Edit and reply -------------------------------------------------------------
  const editId = editing?.id;
  useEffect(() => {
    if (editing) {
      setPanel(null);
      const from = unsaved.current?.id === editing.id ? unsaved.current.text : editing.content;
      unsaved.current = null;
      setEditText(from);
      selection.current = { start: from.length, end: from.length };
      setTimeout(() => input.current?.focus(), 80);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId]);
  const replyId = replying?.id;
  useEffect(() => {
    if (replyId) setTimeout(() => input.current?.focus(), 80);
  }, [replyId]);
  // With a mouse there is no keyboard to pop up: the field is ready as soon as the chat opens.
  useEffect(() => {
    if (!TOUCH && active) input.current?.focus();
  }, [chatId, active]);

  // Browsers do not grow a text area by themselves.
  useLayoutEffect(() => {
    const field = input.current as unknown as HTMLTextAreaElement | null;
    if (!WEB || !field?.style) return;
    field.style.height = '0px';
    field.style.height = `${Math.min(MAX_HEIGHT, Math.max(44, field.scrollHeight))}px`;
    field.style.overflowY = field.scrollHeight > MAX_HEIGHT ? 'auto' : 'hidden';
  }, [text, wide, editId]);

  // --- Sending ----------------------------------------------------------------------
  const send = (message: OutgoingMessage) => {
    letters.send(chatId, { ...message, replyTo: replying });
    onCancelReply();
    onSent(message);
  };
  const parts = useMemo(() => (text.length > MESSAGE_MAX_CHARS ? splitMessage(text, MESSAGE_MAX_CHARS) : [text.trim()]), [text]);
  const tooLong = parts.length > (editing ? 1 : MAX_PARTS);
  const cutText = () => t('chat.long.cut', { count: Math.max(1, text.trim().length - MESSAGE_MAX_CHARS * (editing ? 1 : MAX_PARTS)) });
  const submit = () => {
    const content = text.trim();
    if (tooLong) {
      showToast(cutText(), { tone: 'error' });
      return;
    }
    if (editing) {
      if (!content && !editing.media) return;
      onEndEdit();
      if (content !== editing.content) {
        letters.edit(editing, content).catch((err: unknown) => {
          showToast(errorText(err), { tone: 'error' });
          unsaved.current = { id: editing.id, text: content };
          onEditAgain(editing);
        });
      }
      return;
    }
    if (!content) return;
    parts.forEach((piece, i) => {
      letters.send(chatId, { content: piece, mentions: isGroup ? mentionedIds(piece, people) : [], replyTo: i === 0 ? replying : null });
    });
    onCancelReply();
    onSent({ content });
    setDraft({ text: '', replyToId: null });
    selection.current = { start: 0, end: 0 };
    setCursor(0);
    if (!TOUCH) input.current?.focus();
  };
  const sendFiles = (ready: Picked[], caption: string) => {
    ready.forEach((file, i) => {
      const { kind, ...rest } = file;
      const content = i === 0 ? caption : '';
      const message: OutgoingMessage = { content, mentions: isGroup && content ? mentionedIds(content, people) : [], attachment: { kind, ...rest } };
      letters.send(chatId, { ...message, replyTo: i === 0 ? replying : null });
      if (i === ready.length - 1) onSent(message);
    });
    onCancelReply();
  };

  // --- Mentions -----------------------------------------------------------------------
  const query = isGroup && !editing ? mentionQuery(text, cursor) : null;
  const matches = useMemo(() => (query === null ? [] : people.filter((m) =>
    m.username.toLowerCase().startsWith(query.query) || m.label.toLowerCase().split(/\s+/).some((w) => w.startsWith(query.query))).slice(0, 6)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [query?.query, query === null, people]);
  const [dismissed, setDismissed] = useState(-1);
  const suggesting = query !== null && matches.length > 0 && dismissed !== query.start;
  const chosen = Math.min(picked, matches.length - 1);
  const mention = (index: number) => {
    const person = matches[index];
    if (!person || !query) return;
    put(insertAt(text, { start: query.start, end: cursor }, `@${person.username} `));
    setPicked(0);
  };

  const onKey = (event: { nativeEvent: { key: string }; preventDefault: () => void }) => {
    if (!WEB) return;
    const native = event.nativeEvent as unknown as KeyboardEvent;
    const { key } = native;
    if (native.isComposing) return;
    if (suggesting && ['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(key)) {
      event.preventDefault();
      if (key === 'Escape') setDismissed(query.start);
      else if (key === 'Enter' || key === 'Tab') mention(chosen);
      else setPicked((chosen + (key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length);
      return;
    }
    if (key === 'Enter' && !native.shiftKey && !TOUCH) {
      event.preventDefault();
      submit();
    } else if (key === 'Escape') {
      if (panel) setPanel(null);
      else if (editing) onEndEdit();
      else if (replying) onCancelReply();
    } else if (key === 'ArrowUp' && !text && !editing) {
      event.preventDefault();
      onEditLast();
    }
  };

  // --- Attachments ----------------------------------------------------------------------
  const addFiles = (more: Picked[]) => {
    if (more.length === 0) return;
    if (files.length + more.length > ALBUM_MAX) showToast(t('chat.attach.max', { count: ALBUM_MAX }));
    setFiles([...files, ...more].slice(0, ALBUM_MAX));
  };
  const choose = async (pick: () => Promise<Picked[]>) => {
    // On phones the menu must be gone first: two system windows cannot open over each other.
    if (!WEB) await new Promise((resolve) => setTimeout(resolve, 350));
    try {
      addFiles(await pick());
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    }
  };
  const dragging = useDroppedFiles(active && !editing && sheet === null, addFiles);

  // --- Voice --------------------------------------------------------------------------------
  const allowed = useVoicePermission();
  const recorder = useRef<VoiceRecorderHandle>(null);
  const [recording, setRecordingState] = useState<'held' | 'free' | null>(null);
  const recordingRef = useRef(recording);
  const setRecording = (next: 'held' | 'free' | null) => {
    recordingRef.current = next;
    setRecordingState(next);
  };
  const pressed = useRef(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startVoice = async (held: boolean) => {
    if (recordingRef.current) return;
    if (!(await allowed())) return;
    haptic('tap');
    setPanel(null);
    // The finger may have gone while the system asked for permission: then it stays open, with its buttons.
    setRecording(held && pressed.current ? 'held' : 'free');
  };
  const onRecorded = (result: VoiceRecording | null) => {
    setRecording(null);
    if (!result) return;
    const mime = WEB ? 'audio/webm' : 'audio/mp4';
    void voiceMime(result.uri, mime).then((type) => send({
      attachment: {
        kind: 'voice', uri: result.uri, mime: type, name: `voce.${type.includes('webm') ? 'webm' : type.includes('ogg') ? 'ogg' : 'm4a'}`,
        durationMs: Math.min(MAX_VOICE_MS, Math.round(result.durationMs)),
      },
    }));
  };
  const voice = useRef({ startVoice, setRecording });
  voice.current = { startVoice, setRecording };
  const micPan = useMemo(() => {
    const release = () => {
      pressed.current = false;
      if (holdTimer.current) {
        clearTimeout(holdTimer.current);
        holdTimer.current = null;
        void voice.current.startVoice(false); // a tap
      } else if (recordingRef.current === 'held') recorder.current?.finish(true);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        pressed.current = true;
        holdTimer.current = setTimeout(() => {
          holdTimer.current = null;
          void voice.current.startVoice(true);
        }, 220);
      },
      onPanResponderMove: (_, g) => {
        if (recordingRef.current !== 'held') return;
        if (g.dx < CANCEL_AT) {
          haptic('warning');
          recorder.current?.finish(false);
        } else if (g.dy < LOCK_AT) {
          haptic('success');
          voice.current.setRecording('free');
        }
      },
      onPanResponderRelease: release,
      onPanResponderTerminate: release,
    });
  }, []);

  // --- Panels ----------------------------------------------------------------------------------
  // Back closes the emoji, a recording, an edit or a reply before it leaves the chat.
  const onScreen = useIsFocused();
  const modeOpen = onScreen && (panel !== null || recording !== null || editing !== null || (replying !== null && replyIsNew));
  const closeMode = () => {
    if (panel !== null) setPanel(null);
    else if (recording !== null) recorder.current?.finish(false);
    else if (editing) onEndEdit();
    else onCancelReply();
  };
  useBackCloses(modeOpen, closeMode);
  useHardwareBack(modeOpen, closeMode);
  useEscape(modeOpen && active, closeMode);
  const togglePanel = () => {
    if (panel) {
      setPanel(null);
      input.current?.focus();
    } else {
      Keyboard.dismiss();
      setPanel('emoji');
    }
  };
  const floating = wide;
  const panelView = panel ? (
    <View style={floating ? styles.floating : styles.docked} testID="panel">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingBottom: 8 }}>
        <View style={{ flex: 1 }}>
          <Segmented
            label={t('chat.panel')} value={panel} onChange={setPanel}
            options={[{ value: 'emoji', label: t('chat.emoji.title') }, { value: 'stickers', label: t('chat.stickers.short') }]}
          />
        </View>
        {panel === 'emoji' ? (
          <IconButton icon="backspace-outline" label={t('common.delete')} onPress={() => put(deleteBefore(text, selection.current), floating)} />
        ) : null}
      </View>
      {panel === 'emoji'
        ? <EmojiPicker height={floating ? 320 : 280} onPick={(emoji) => put(insertAt(text, selection.current, emoji), floating)} />
        : (
          <StickerPicker
            height={floating ? 320 : 280}
            onPick={(sticker) => {
              if (editing) onEndEdit();
              send({ sticker });
              if (floating) setPanel(null);
            }}
          />
        )}
    </View>
  ) : null;

  const banner = editing ?? replying;
  const showMic = !recording ? !text.trim() && !editing : recording === 'held';
  return (
    <View style={styles.wrap}>
      {floating && panel ? <Press accessibilityLabel={t('common.close')} onPress={() => setPanel(null)} style={styles.behind}>{null}</Press> : null}
      {floating ? panelView : null}
      {suggesting ? (
        <View style={styles.people} accessibilityRole="menu" testID="mentions">
          {matches.map((person, i) => (
            <Press key={person.id} onPress={() => mention(i)} effect="highlight" accessibilityRole="menuitem" accessibilityLabel={person.label} style={[styles.person, i === chosen && !TOUCH ? styles.personOn : null]}>
              <Txt variant="label" color="textStrong">{person.label}</Txt>
              <Txt variant="small">@{person.username}</Txt>
            </Press>
          ))}
        </View>
      ) : null}
      {banner ? (
        <View style={styles.banner} testID={editing ? 'editing' : 'replying'}>
          <Ionicons name={editing ? 'create-outline' : 'arrow-undo-outline'} size={19} color={colors.primary} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt variant="caption" color="primary">
              {editing ? t('chat.editing') : t('chat.replyTo', { name: nameOf(replying as ChatMessage, myId, pigeonName, t('common.you')) })}
            </Txt>
            <Txt variant="small" numberOfLines={1}>{plainText(messagePreview(banner, t))}</Txt>
          </View>
          <IconButton icon="close" label={t('common.cancel')} size={36} iconSize={19} onPress={editing ? onEndEdit : onCancelReply} />
        </View>
      ) : null}

      {text.length > MESSAGE_MAX_CHARS - COUNT_FROM ? (
        <Txt variant="caption" color={tooLong ? 'red' : 'muted'} style={styles.counter} accessibilityLiveRegion="polite" testID="counter">
          {tooLong ? cutText()
            : parts.length > 1 ? t('chat.long.parts', { count: parts.length }) : `${text.length}/${MESSAGE_MAX_CHARS}`}
        </Txt>
      ) : null}
      <View style={styles.row}>
        {recording ? (
          <VoiceRecorder ref={recorder} onDone={onRecorded} held={recording === 'held'} hint={t('chat.voiceHeld')} />
        ) : (
          <>
            {editing ? null : (
              <Press
                onPress={(event) => {
                  setPanel(null);
                  setAttach({ at: { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY - 300 } });
                }}
                feedback="tap" effect="highlight" accessibilityLabel={t('chat.attach')} style={styles.plus} testID="attach"
              >
                <Ionicons name="add" size={27} color={colors.primary} />
              </Press>
            )}
            <View style={[styles.field, focused ? styles.fieldOn : null]}>
              <TextInput
                ref={input}
                value={text}
                onChangeText={write}
                onSelectionChange={(event) => {
                  selection.current = event.nativeEvent.selection;
                  setCursor(event.nativeEvent.selection.end);
                }}
                onKeyPress={onKey as never}
                onBlur={() => setFocused(false)}
                onFocus={() => {
                  setFocused(true);
                  if (!floating) setPanel(null);
                }}
                placeholder={editing ? t('chat.editing') : title.length > 14 ? t('chat.placeholderShort') : t('chat.placeholder', { username: title })}
                placeholderTextColor={colors.faint}
                accessibilityLabel={t('chat.placeholder', { username: title })}
                multiline
                {...(WEB ? { rows: 1 } : null)}
                keyboardAppearance={scheme}
                selectionColor={colors.primary}
                cursorColor={colors.primary}
                maxFontSizeMultiplier={1.6}
                style={styles.input}
                testID="composer-input"
              />
              <Press onPress={togglePanel} feedback="tap" effect="highlight" accessibilityLabel={t(panel && !floating ? 'chat.keyboard' : 'chat.panel')} style={styles.smile} testID="open-panel">
                <Ionicons name={panel && !floating ? 'keypad-outline' : 'happy-outline'} size={23} color={colors.muted} />
              </Press>
            </View>
          </>
        )}
        {showMic ? (
          <View
            key="mic"
            {...micPan.panHandlers}
            style={[styles.mic, recording === 'held' ? styles.micHeld : null]}
            accessible accessibilityRole="button" accessibilityLabel={t('chat.voiceStart')} accessibilityHint={t('chat.voiceHint')}
            onAccessibilityTap={() => void startVoice(false)}
            {...(WEB ? { tabIndex: 0, onKeyDown: (e: { nativeEvent: { key: string } }) => {
              if (e.nativeEvent.key === 'Enter') void startVoice(false);
            } } : null)}
            testID="mic"
          >
            {recording === 'held' ? <View style={styles.lock} pointerEvents="none"><Ionicons name="lock-open-outline" size={17} color={colors.muted} /><Ionicons name="chevron-up" size={15} color={colors.muted} /></View> : null}
            <Ionicons name="mic" size={22} color={recording === 'held' ? colors.onPink : colors.primaryDeep} />
          </View>
        ) : !recording ? (
          <IconButton
            icon={editing ? 'checkmark' : 'arrow-up'} label={t(editing ? 'common.save' : 'chat.send')} tone="primary" size={46} iconSize={23}
            disabled={editing ? !text.trim() && !editing.media : !text.trim()} onPress={submit}
          />
        ) : null}
      </View>
      {floating ? null : panelView}

      <Menu
        visible={attach !== null} onClose={() => setAttach(null)} anchor={attach?.at} title={wide ? undefined : t('chat.attach')}
        items={[
          TOUCH && { label: t('chat.attach.camera'), icon: 'camera-outline', onPress: () => void choose(takePhoto) },
          { label: t('chat.attach.photos'), icon: 'images-outline', onPress: () => void choose(() => pickPhotos(ALBUM_MAX)) },
          { label: t('chat.attach.file'), icon: 'document-outline', onPress: () => void choose(pickFiles) },
          { label: t('chat.attach.poll'), icon: 'stats-chart-outline', onPress: () => setSheet('poll') },
          { label: t('chat.attach.postcard'), icon: 'mail-outline', detail: postcardBlock ?? undefined, disabled: postcardBlock !== null, onPress: () => setSheet('postcard') },
        ]}
      />
      <AttachmentPreview files={files} onChange={setFiles} onAdd={() => void choose(() => pickPhotos(ALBUM_MAX - files.length))} onSend={sendFiles} />
      <PollSheet visible={sheet === 'poll'} onClose={() => setSheet(null)} onSend={(poll) => send({ poll })} />
      <PostcardSheet visible={sheet === 'postcard'} onClose={() => setSheet(null)} onSend={(content, postcard) => send({ content, postcard })} />
      {dragging ? (
        <View style={styles.drop} pointerEvents="none">
          <Ionicons name="cloud-upload-outline" size={26} color={colors.onPink} />
          <Txt variant="heading" color="onPink">{t('chat.attach.drop')}</Txt>
        </View>
      ) : null}
    </View>
  );
}

/** Browsers choose their own recording format (Safari: mp4, Firefox: ogg); the blob knows which. */
async function voiceMime(uri: string, fallback: string): Promise<string> {
  if (!WEB) return fallback;
  try {
    return (await (await fetch(uri)).blob()).type.split(';')[0].replace('video/', 'audio/') || fallback;
  } catch {
    return fallback;
  }
}

function nameOf(message: ChatMessage, myId: number, pigeon: string, you: string): string {
  if (message.userId === myId) return you;
  return message.authorKind === 'pigeon' ? pigeon : message.author?.displayName?.trim() || message.author?.username || '';
}

const useStyles = makeStyles(({ colors, radius, shadow }) => ({
  wrap: { backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, zIndex: 5 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, paddingHorizontal: 8, paddingVertical: 7 },
  counter: { textAlign: 'right', paddingHorizontal: 18, paddingTop: 7 },
  plus: { width: 44, height: 46, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  field: {
    flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-end', borderRadius: 23, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border,
  },
  fieldOn: { borderColor: colors.primary },
  input: {
    flex: 1, minWidth: 0, minHeight: 44, maxHeight: MAX_HEIGHT, paddingLeft: 16, paddingRight: 4, paddingTop: 11, paddingBottom: 11,
    // Under 16 px iPhones zoom the page when the field gets the focus.
    fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: colors.textStrong, textAlignVertical: 'center',
    ...(WEB ? ({ outlineStyle: 'none', resize: 'none' } as object) : null),
  },
  smile: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  mic: {
    width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft,
    ...(WEB ? ({ cursor: 'pointer', touchAction: 'none', userSelect: 'none' } as object) : null),
  },
  micHeld: { backgroundColor: colors.pinkStrong, transform: [{ scale: 1.25 }] },
  lock: { position: 'absolute', bottom: 58, alignItems: 'center', gap: 2, paddingVertical: 8, paddingHorizontal: 7, borderRadius: 17, backgroundColor: colors.surface, ...shadow.md },
  banner: {
    flexDirection: 'row', alignItems: 'center', gap: 11, marginHorizontal: 10, marginTop: 8, paddingLeft: 12, paddingRight: 4, minHeight: 48,
    borderRadius: 14, backgroundColor: colors.surface3,
  },
  people: {
    position: 'absolute', bottom: '100%', left: 8, right: 8, maxWidth: 420, marginBottom: 6, padding: 5, borderRadius: radius.md, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border, ...shadow.md,
  },
  person: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 11 },
  personOn: { backgroundColor: colors.primarySoft },
  docked: { paddingTop: 4 },
  floating: {
    position: 'absolute', bottom: '100%', right: 12, width: 390, marginBottom: 8, paddingTop: 10, borderRadius: radius.lg, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border, zIndex: 3, ...shadow.lg,
  },
  behind: { position: 'absolute', left: -2000, right: -2000, bottom: 0, height: 4000, zIndex: 2, ...(WEB ? ({ cursor: 'default' } as object) : null) },
  drop: {
    position: 'absolute', left: 12, right: 12, bottom: 10, height: 120, borderRadius: radius.lg, backgroundColor: colors.pink, borderWidth: 2, borderStyle: 'dashed',
    borderColor: colors.pinkStrong, alignItems: 'center', justifyContent: 'center', gap: 6, zIndex: 9,
  },
}));

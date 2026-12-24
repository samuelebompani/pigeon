// Pieces of the composer that stand on their own: attachment preview, new poll, new postcard, drops on the page.
import React, { useEffect, useRef, useState } from 'react';
import { Modal, Platform, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  MESSAGE_MAX_CHARS, POLL_MAX_OPTIONS, POLL_OPTION_MAX, POLL_QUESTION_MAX, POSTCARD_DESIGNS, POSTCARD_FLIGHTS_S, type PostcardDesign,
} from '@pigeon/shared';
import { PostcardArt } from '../art';
import { PipPoster } from '../components/PipPoster';
import type { OutgoingMessage } from '../data';
import { useErrorText, useI18n } from '../i18n';
import { useTheme } from '../theme';
import { ModalToasts } from '../toast';
import { Button, closedKeyboard, Field, IconButton, KeyboardArea, Press, Sheet, Switch, Txt, useBackCloses, useToast } from '../ui';
import { fromWebFiles, prepare, type Picked } from './attachments';
import { useRoom } from './room';
import { ALBUM_MAX, formatBytes } from './rows';
import { COUNT_FROM } from './text';

// --- Preview before sending ------------------------------------------------------------------------

/** What was picked, pasted or dropped, with a caption. Photos are made smaller here, just before they leave. */
export function AttachmentPreview({ files, onChange, onAdd, onSend }: {
  files: Picked[]; onChange: (files: Picked[]) => void; onAdd: () => void; onSend: (files: Picked[], caption: string) => void;
}) {
  const { colors } = useTheme();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const insets = useSafeAreaInsets();
  const [caption, setCaption] = useState('');
  const [current, setCurrent] = useState(0);
  const [busy, setBusy] = useState(false);
  const shown = files[Math.min(current, files.length - 1)];
  const cancelled = useRef(false);
  const cancel = () => {
    cancelled.current = true;
    onChange([]);
  };
  const open = files.length > 0;
  useEffect(() => {
    if (open) return;
    setCaption('');
    setCurrent(0);
  }, [open]);
  const tooLong = caption.trim().length > MESSAGE_MAX_CHARS;
  const send = async () => {
    if (busy || tooLong) return;
    setBusy(true);
    cancelled.current = false;
    const ready: Picked[] = [];
    // One at a time: a dozen full-size photos in memory together is too much for a phone.
    for (const file of files) {
      if (cancelled.current) break;
      try {
        ready.push(await prepare(file));
      } catch (err) {
        showToast(`${file.name}: ${errorText(err)}`, { tone: 'error' });
      }
    }
    setBusy(false);
    if (cancelled.current) return;
    if (ready.length > 0) onSend(ready, caption.trim());
    onChange([]);
  };
  useBackCloses(Boolean(shown), cancel);
  if (!shown) return null;
  return (
    <Modal visible animationType="fade" onRequestClose={() => { if (!closedKeyboard()) cancel(); }} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, backgroundColor: '#0B151E' }} testID="attachment-preview">
        <KeyboardArea offset={0}>
          <View style={{ paddingTop: insets.top + 6, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }}>
            <IconButton icon="close" label={t('common.cancel')} onPress={cancel} style={dark.button} />
            <Txt variant="heading" style={{ flex: 1, textAlign: 'center', color: '#FFFFFF' }}>{files.length > 1 ? `${Math.min(current, files.length - 1) + 1} / ${files.length}` : ''}</Txt>
            <IconButton
              icon="trash-outline" label={t('chat.attach.remove')} style={dark.button}
              onPress={() => onChange(files.filter((f) => f !== shown))}
            />
          </View>
          <View style={{ flex: 1, minHeight: 0, padding: 12, alignItems: 'center', justifyContent: 'center' }}>
            {shown.kind === 'image' ? <Image source={{ uri: shown.uri }} style={StyleSheet.absoluteFill} contentFit="contain" /> : (
              <View style={{ alignItems: 'center', gap: 10, maxWidth: 300 }}>
                <Ionicons name={shown.kind === 'video' ? 'videocam' : 'document-text'} size={72} color="#FFC9D6" />
                <Txt variant="heading" center style={{ color: '#FFFFFF' }}>{shown.name}</Txt>
                {shown.sizeBytes ? <Txt variant="small" style={{ color: '#C9D6E2' }}>{formatBytes(shown.sizeBytes, locale)}</Txt> : null}
              </View>
            )}
          </View>
          <ScrollView horizontal style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 12, paddingVertical: 8, flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
            {files.length > 1 ? files.map((file, i) => (
              <Press
                key={file.uri} onPress={() => setCurrent(i)} accessibilityLabel={`${i + 1} / ${files.length}`} accessibilityState={{ selected: file === shown }}
                style={[dark.thumb, { borderColor: file === shown ? colors.pinkStrong : 'transparent' }]}
              >
                {file.kind === 'image' ? <Image source={{ uri: file.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  : <Ionicons name={file.kind === 'video' ? 'videocam' : 'document-text'} size={22} color="#FFFFFF" />}
              </Press>
            )) : null}
            {files.length < ALBUM_MAX && shown.kind !== 'file' ? (
              <Press onPress={onAdd} accessibilityLabel={t('chat.attach.more')} style={dark.thumb}><Ionicons name="add" size={26} color="#FFFFFF" /></Press>
            ) : null}
          </ScrollView>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, padding: 12, paddingBottom: Math.max(12, insets.bottom), width: '100%', maxWidth: 720, alignSelf: 'center' }}>
            <View style={{ flex: 1, gap: 6 }}>
              {caption.length > MESSAGE_MAX_CHARS - COUNT_FROM ? (
                <Txt variant="caption" accessibilityLiveRegion="polite" style={{ color: tooLong ? '#FFC9D6' : '#C9D6E2' }} testID="caption-counter">
                  {tooLong ? t('chat.long.cut', { count: caption.trim().length - MESSAGE_MAX_CHARS }) : `${caption.length}/${MESSAGE_MAX_CHARS}`}
                </Txt>
              ) : null}
              <Field
                value={caption} onChangeText={setCaption} placeholder={t('chat.attach.caption')} accessibilityLabel={t('chat.attach.caption')}
                onSubmitEditing={() => void send()} submitBehavior="submit"
              />
            </View>
            <Button title={busy ? '' : t('chat.send')} icon="arrow-up" variant="pink" size="lg" loading={busy} disabled={tooLong} onPress={() => void send()} />
          </View>
        </KeyboardArea>
      </View>
      <ModalToasts belowHeader />
    </Modal>
  );
}
const dark = StyleSheet.create({
  button: { backgroundColor: '#FFFFFF' },
  thumb: { width: 54, height: 54, borderRadius: 13, borderWidth: 2.5, borderColor: 'transparent', overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
});

// --- Poll ----------------------------------------------------------------------------------------------

export function PollSheet({ visible, onClose, onSend }: { visible: boolean; onClose: () => void; onSend: (poll: NonNullable<OutgoingMessage['poll']>) => void }) {
  const { t } = useI18n();
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [multiple, setMultiple] = useState(false);
  const filled = options.map((o) => o.trim()).filter(Boolean);
  const repeated = new Set(filled.map((o) => o.toLowerCase())).size !== filled.length;
  const ready = question.trim() !== '' && filled.length >= 2 && !repeated;
  const change = (index: number, text: string) => {
    const next = options.map((o, i) => (i === index ? text : o));
    // There is always one empty line to go on with.
    if (index === next.length - 1 && text.trim() && next.length < POLL_MAX_OPTIONS) next.push('');
    setOptions(next);
  };
  const send = () => {
    onSend({ question: question.trim(), options: filled, multiple });
    onClose();
    setQuestion('');
    setOptions(['', '']);
    setMultiple(false);
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={t('chat.poll.new')} footer={<Button title={t('chat.poll.send')} onPress={send} disabled={!ready} fullWidth size="lg" />}>
      <Field label={t('chat.poll.question')} placeholder={t('chat.poll.questionHint')} value={question} onChangeText={setQuestion} maxLength={POLL_QUESTION_MAX} counter />
      <Txt variant="label">{t('chat.poll.options')}</Txt>
      {options.map((option, i) => (
        <Field
          key={i} value={option} onChangeText={(text) => change(i, text)} maxLength={POLL_OPTION_MAX}
          placeholder={t('chat.poll.optionN', { n: i + 1 })} accessibilityLabel={t('chat.poll.optionN', { n: i + 1 })}
          right={options.length > 2 && option ? <IconButton icon="close" size={32} iconSize={17} label={t('common.delete')} onPress={() => setOptions(options.filter((_, j) => j !== i))} /> : undefined}
        />
      ))}
      {repeated ? <Txt variant="small" color="red">{t('chat.poll.repeated')}</Txt> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48 }}>
        <Txt style={{ flex: 1 }}>{t('chat.poll.multiple')}</Txt>
        <Switch value={multiple} onValueChange={setMultiple} label={t('chat.poll.multiple')} />
      </View>
    </Sheet>
  );
}

// --- Postcard --------------------------------------------------------------------------------------------

export function PostcardSheet({ visible, onClose, onSend }: {
  visible: boolean; onClose: () => void; onSend: (content: string, postcard: NonNullable<OutgoingMessage['postcard']>) => void;
}) {
  const { colors, radius } = useTheme();
  const { t, tx } = useI18n();
  const { pigeonName, pigeonStyle, pigeonStage } = useRoom();
  const { width } = useWindowDimensions();
  const [design, setDesign] = useState<PostcardDesign>('skyline');
  const [flight, setFlight] = useState<number>(POSTCARD_FLIGHTS_S[1]);
  const [text, setText] = useState('');
  const large = Math.min(320, width - 64);
  const send = () => {
    onSend(text.trim(), { design, flightSeconds: flight });
    onClose();
    setText('');
  };
  return (
    <Sheet
      visible={visible} onClose={onClose} title={t('postcard.title')}
      footer={<Button title={t('postcard.send', { name: pigeonName })} variant="pink" icon="paper-plane" size="lg" fullWidth disabled={!text.trim()} onPress={send} />}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <PipPoster pose="happy" size={58} style={pigeonStyle} stage={pigeonStage} />
        <Txt variant="small" style={{ flex: 1 }}>{t('chat.postcard.intro', { name: pigeonName })}</Txt>
      </View>
      <View style={{ alignSelf: 'center', borderWidth: 6, borderColor: '#FFF7EC', borderRadius: radius.md, overflow: 'hidden', backgroundColor: '#FFF7EC' }}>
        <PostcardArt design={design} width={large} height={Math.round(large * 0.6)} pigeon={pigeonStyle} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }} accessibilityRole="radiogroup">
        {POSTCARD_DESIGNS.map((d) => (
          <Press
            key={d} onPress={() => setDesign(d)} accessibilityRole="radio" accessibilityState={{ checked: d === design }} aria-checked={d === design}
            accessibilityLabel={tx(`postcard.design.${d}`)} feedback="select"
            style={{ borderRadius: 11, overflow: 'hidden', borderWidth: 3, borderColor: d === design ? colors.pinkStrong : 'transparent' }}
          >
            <PostcardArt design={d} width={72} height={46} />
          </Press>
        ))}
      </View>
      <Field
        label={t('postcard.write')} placeholder={t('postcard.placeholder')} value={text} onChangeText={setText}
        multiline maxLength={280} counter testID="postcard-field"
      />
      <Txt variant="label">{t('postcard.flight')}</Txt>
      <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup">
        {POSTCARD_FLIGHTS_S.map((s) => {
          const on = s === flight;
          return (
            <Press
              key={s} onPress={() => setFlight(s)} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} feedback="select"
              accessibilityLabel={tx(`postcard.flight.${s}`)}
              style={{ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: on ? colors.primary : colors.surface3 }}
            >
              <Txt variant="label" center color={on ? 'onPrimary' : 'text'}>{tx(`postcard.time.${s}`)}</Txt>
              <Txt variant="caption" center color={on ? 'onPrimary' : 'muted'}>{tx(`postcard.flight.${s}`)}</Txt>
            </Press>
          );
        })}
      </View>
      <Txt variant="small">{t('postcard.flightHint', { name: pigeonName })}</Txt>
    </Sheet>
  );
}

// --- Paste and drop on the web ---------------------------------------------------------------------------

/** Calls `onFiles` for files pasted or dropped anywhere on the page. True while something is being dragged over it. */
export function useDroppedFiles(enabled: boolean, onFiles: (files: Picked[]) => void): boolean {
  const [dragging, setDragging] = useState(false);
  const handler = useRef(onFiles);
  handler.current = onFiles;
  useEffect(() => {
    if (Platform.OS !== 'web' || !enabled) return undefined;
    let depth = 0;
    const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth += 1;
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const over = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      const files = fromWebFiles(event.dataTransfer?.files ?? []);
      if (files.length) handler.current(files);
    };
    const paste = (event: ClipboardEvent) => {
      const files = fromWebFiles(event.clipboardData?.files ?? []);
      // Office programs put a picture of the text next to the text: then the text is what was meant.
      if (!files.length || event.clipboardData?.getData('text/plain')) return;
      event.preventDefault();
      handler.current(files);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    window.addEventListener('paste', paste);
    return () => {
      setDragging(false);
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
      window.removeEventListener('paste', paste);
    };
  }, [enabled]);
  return dragging;
}

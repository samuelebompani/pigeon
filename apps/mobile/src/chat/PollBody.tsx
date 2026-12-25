import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Poll } from '@pigeon/shared';
import { PipPoster } from '../components/PipPoster';
import type { ChatMessage } from '../data';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import { Press, Txt } from '../ui';
import { useRoom } from './room';

/** A poll you can vote in without leaving the chat. The bars appear once you have voted. */
export function PollBody({ message, mine }: { message: ChatMessage; mine: boolean }) {
  const poll = message.poll as Poll;
  const { colors } = useTheme();
  const { t } = useI18n();
  const { actions, canAct, isGroup, pigeonName, pigeonStyle, pigeonStage } = useRoom();
  const [pecking, setPecking] = useState(false);
  // Shown at once; the server's answer brings new `options` and this is forgotten.
  const [guess, setGuess] = useState<{ base: Poll; chosen: number[] } | null>(null);
  const chosen = guess?.base === poll ? guess.chosen : poll.options.flatMap((o, i) => (o.mine ? [i] : []));
  const open = !poll.closed && canAct && !message.pending;
  const results = chosen.length > 0 || poll.closed || mine;
  const votes = poll.options.map((o, i) => o.votes - (o.mine ? 1 : 0) + (chosen.includes(i) ? 1 : 0));
  const most = Math.max(1, ...votes);
  const text = mine ? colors.onBubbleMine : colors.onBubbleTheirs;
  const soft = mine ? colors.onBubbleMineMuted : colors.muted;
  const track = mine ? 'rgba(255,255,255,0.2)' : colors.surface3;

  // Undefined: a server that does not know about it yet.
  const canPeck = open && pigeonStyle !== null && poll.pigeonPick === null;
  const peck = () => {
    setPecking(true);
    void actions.peck(message).finally(() => setPecking(false));
  };
  const choose = (index: number) => {
    const next = poll.multiple
      ? (chosen.includes(index) ? chosen.filter((i) => i !== index) : [...chosen, index])
      : chosen.includes(index) ? [] : [index];
    const mark = { base: poll, chosen: next };
    setGuess(mark);
    void actions.vote(message, next).then((saved) => {
      if (!saved) setGuess((now) => (now === mark ? null : now));
    });
  };

  return (
    <View style={{ gap: 6, width: 280, maxWidth: '100%' }}>
      <Txt variant="heading" style={{ color: text }}>{poll.question}</Txt>
      <Txt variant="caption" style={{ color: soft }}>{t(poll.closed ? 'chat.poll.closed' : poll.multiple ? 'chat.poll.pickMany' : 'chat.poll.pickOne')}</Txt>
      {poll.options.map((option, i) => {
        const selected = chosen.includes(i);
        return (
          <Press
            key={i}
            onPress={open ? () => choose(i) : undefined}
            onLongPress={() => actions.openMenu(message, null)}
            disabled={!open}
            feedback="select"
            accessibilityRole={poll.multiple ? 'checkbox' : 'radio'}
            accessibilityState={{ checked: selected, disabled: !open }}
            aria-checked={selected}
            accessibilityLabel={[results ? t('chat.poll.option', { text: option.text, count: votes[i] }) : option.text, poll.pigeonPick === i ? t('chat.poll.pecked') : ''].filter(Boolean).join('. ')}
            style={styles.option}
          >
            <Ionicons
              name={selected ? 'checkmark-circle' : poll.multiple ? 'square-outline' : 'ellipse-outline'}
              size={22} color={selected ? (mine ? colors.pink : colors.primary) : soft}
            />
            <View style={{ flex: 1, gap: 4 }}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Txt style={{ flex: 1, color: text }}>{option.text}</Txt>
                {results ? <Txt variant="label" style={{ color: text }}>{votes[i]}</Txt> : null}
              </View>
              <View style={[styles.track, { backgroundColor: track }]}>
                <View style={{ height: 6, borderRadius: 3, width: `${results ? (votes[i] / most) * 100 : 0}%`, backgroundColor: mine ? colors.pink : colors.primary }} />
              </View>
              {poll.pigeonPick === i ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} testID="poll-pecked">
                  <PipPoster pose="coo" size={30} style={pigeonStyle} stage={pigeonStage} />
                  <Txt variant="caption" style={{ color: soft, flexShrink: 1 }}>{t('chat.poll.pecked')}</Txt>
                </View>
              ) : null}
            </View>
          </Press>
        );
      })}
      {canPeck ? (
        <Press
          onPress={peck} disabled={pecking} feedback="select" effect="scale" testID="poll-peck"
          style={[styles.peck, { backgroundColor: track, opacity: pecking ? 0.6 : 1 }]}
        >
          <PipPoster pose="coo" size={30} style={pigeonStyle} stage={pigeonStage} />
          <Txt variant="label" style={{ color: text, flexShrink: 1 }}>{t('chat.poll.peck', { name: pigeonName })}</Txt>
        </Press>
      ) : null}
      <Press
        onPress={() => actions.openVoters(message)}
        disabled={!isGroup || poll.totalVoters === 0}
        hitSlop={8}
        accessibilityLabel={t('chat.poll.voters')}
        style={{ alignSelf: 'flex-start', minHeight: 20 }}
      >
        <Txt variant="caption" style={{ color: soft, textDecorationLine: isGroup && poll.totalVoters > 0 ? 'underline' : 'none' }}>
          {poll.totalVoters === 0 ? t('chat.poll.noVotes') : t('chat.poll.people', { count: poll.totalVoters })}
        </Txt>
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  peck: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, borderRadius: 20, paddingHorizontal: 12, alignSelf: 'flex-start' },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
});

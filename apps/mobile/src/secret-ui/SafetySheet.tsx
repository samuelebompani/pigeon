import React, { useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSecretChats } from '../data';
import { useErrorText, useI18n } from '../i18n';
import { fonts, makeStyles, useTheme } from '../theme';
import { formatSafetyNumber, type SecretChatView } from '../secret/manager';
import { Button, Sheet, Txt } from '../ui';
import { renamedNames, trustOf } from './view';

/** Compare the 60 digits. The only thing that rules out a dishonest server, so it is explained step by step. */
export function SafetySheet({ visible, onClose, chat }: { visible: boolean; onClose: () => void; chat: SecretChatView }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const errorText = useErrorText();
  const styles = useStyles();
  const { manager } = useSecretChats();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trust = trustOf(chat);
  const name = chat.partner.displayName || chat.partner.username;
  const digits = chat.safetyNumber ? formatSafetyNumber(chat.safetyNumber) : '';
  const set = async (verified: boolean) => {
    if (!manager) return;
    setBusy(true);
    setError(null);
    try {
      await manager.setVerified(chat.chatId, verified);
      if (verified) onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const steps = [['people-outline', t('secret.numberHow')], ['checkmark-circle-outline', t('secret.numberSame')], ['close-circle-outline', t('secret.numberDifferent')]] as const;
  return (
    <Sheet visible={visible} onClose={onClose} title={t('secret.number')}>
      {trust === 'renamed' ? (
        <View style={styles.renamed}>
          <Txt variant="label">{t('secret.renamed', renamedNames(chat))}</Txt>
          <Txt variant="small" color="text">{t('secret.renamedBody')}</Txt>
        </View>
      ) : null}
      <View style={styles.digits} accessible accessibilityLabel={t('secret.numberLabel', { digits })} testID="safety-number">
        {digits.split(' ').map((group, i) => <Txt key={i} style={styles.group} maxFontSizeMultiplier={1.3}>{group}</Txt>)}
      </View>
      {steps.map(([icon, text]) => (
        <View key={icon} style={{ flexDirection: 'row', gap: 10 }}>
          <Ionicons name={icon} size={20} color={colors.violetDeep} />
          <Txt style={{ flex: 1 }}>{text}</Txt>
        </View>
      ))}
      {trust === 'verified' ? <Txt variant="label" color="greenStrong">{t('secret.verifiedBody', { name })}</Txt> : null}
      {error ? <Txt variant="label" color="red">{error}</Txt> : null}
      {trust === 'verified' ? <Button title={t('secret.numberUndo')} variant="ghost" loading={busy} onPress={() => void set(false)} />
        : <Button title={t(trust === 'renamed' ? 'secret.renamedOk' : 'secret.numberConfirm')} icon="shield-checkmark" size="lg" loading={busy} disabled={!digits || chat.keysChanged} onPress={() => void set(true)} />}
      {trust === 'renamed' ? <Button title={t('secret.numberUndo')} variant="ghost" disabled={busy} onPress={() => void set(false)} /> : null}
    </Sheet>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  digits: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', backgroundColor: colors.woodPale, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.woodSoft, paddingVertical: 14, paddingHorizontal: 6 },
  group: { width: '25%', minWidth: 72, textAlign: 'center', fontFamily: fonts.displayBold, fontSize: 19, lineHeight: 34, letterSpacing: 1.5, color: colors.textStrong, fontVariant: ['tabular-nums'] },
  renamed: { backgroundColor: colors.beakSoft, borderRadius: radius.md, padding: 12, gap: 3 },
}));

import React, { useState } from 'react';
import { View } from 'react-native';
import { usePreventRemove, useRouter } from 'expo-router';
import { AVATAR_COLOR_HEX, AVATAR_COLORS, AVATAR_IDS, BIO_MAX, DISPLAY_NAME_MAX, normalizeAvatarId } from '@pigeon/shared';
import { displayName, uploadAvatar, useSettings } from '../../../src/data';
import { useAction } from '../../../src/home/useAction';
import { useErrorText, useI18n } from '../../../src/i18n';
import { goBack } from '../../../src/navigation';
import { fieldOf, isValidUsername } from '../../../src/settings/logic';
import { PhotoButton } from '../../../src/settings/PhotoButton';
import { SettingsPage } from '../../../src/settings/SettingsPage';
import { Avatar, Button, Field, makeStyles, Press, Section, Txt, useBackCloses, useDialog, useTheme, UserAvatar, useToast } from '../../../src/ui';

export default function EditProfileScreen() {
  const { t } = useI18n();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const styles = useStyles();
  const { colors } = useTheme();
  const { me, update } = useSettings();
  const { run } = useAction();
  const [name, setName] = useState(me?.displayName ?? '');
  const [bio, setBio] = useState(me?.bio ?? '');
  const [username, setUsername] = useState(me?.username ?? '');
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dialog = useDialog();
  const router = useRouter();
  const changed = me !== null && (name.trim() !== (me.displayName ?? '') || bio.trim() !== me.bio || username.trim() !== me.username);
  const ask = () => dialog.confirm({
    title: t('settings.unsaved.title'), body: t('settings.unsaved.body'), confirmLabel: t('settings.unsaved.leave'), cancelLabel: t('settings.unsaved.stay'), danger: true,
  });
  const allow = usePreventRemove(changed, ({ repeat }) => void ask().then((leave) => leave && repeat()));
  // The browser's own Back button does not ask the navigator first.
  useBackCloses(changed, () => void ask().then((leave) => {
    if (!leave) return;
    allow();
    goBack(router, '/profile');
  }));
  if (!me) return null;
  const save = async () => {
    if (!isValidUsername(username)) {
      setUsernameError(t('error.auth.username_invalid'));
      return;
    }
    setSaving(true);
    try {
      await update({
        displayName: name.trim() || null, bio: bio.trim(), ...(username.trim() !== me.username ? { username: username.trim() } : {}),
      });
      showToast(t('settings.saved'), { tone: 'success' });
    } catch (error) {
      if (fieldOf(error) === 'username') setUsernameError(errorText(error));
      else showToast(errorText(error), { tone: 'error' });
    } finally {
      setSaving(false);
    }
  };
  return (
    <SettingsPage title={t('settings.edit')}>
      <View style={{ alignItems: 'center', gap: 6 }}>
        <PhotoButton size={112} hasPhoto={me.avatarUrl !== null} label={t('settings.photo.title')} onPick={async (file) => update({ avatarMediaId: file ? await uploadAvatar(file) : null })}>
          <UserAvatar user={me} size={112} ring />
        </PhotoButton>
      </View>
      <View style={{ gap: 14 }}>
        <Field label={t('settings.name')} value={name} onChangeText={setName} maxLength={DISPLAY_NAME_MAX} counter placeholder={displayName(me)} hint={t('settings.nameHint')} autoComplete="name" testID="display-name" />
        <Field
          label={t('auth.username')} value={username} icon="at" autoCapitalize="none" autoCorrect={false} maxLength={20} error={usernameError} hint={t('settings.usernameHint')}
          onChangeText={(value) => {
            setUsername(value);
            setUsernameError(null);
          }}
        />
        <Field label={t('settings.bio')} value={bio} onChangeText={setBio} maxLength={BIO_MAX} counter multiline placeholder={t('settings.bioPlaceholder')} testID="bio" />
        <Button title={t('common.save')} size="lg" fullWidth disabled={!changed} loading={saving} onPress={() => void save()} />
      </View>
      <Section title={t('settings.badge')} footer={t('settings.badgeHint')}>
        <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel={t('profile.avatar')}>
          {AVATAR_IDS.map((id) => {
            const active = normalizeAvatarId(me.avatarEmoji) === id;
            return (
              <Press key={id} accessibilityRole="radio" accessibilityLabel={t(`avatar.${id}`)} accessibilityState={{ checked: active }} aria-checked={active} feedback="select"
                onPress={() => void run('avatar', () => update({ avatarEmoji: id }))} style={[styles.pick, active ? { borderColor: colors.primary } : null]}
              >
                <Avatar emoji={id} color={me.avatarColor} size={52} />
              </Press>
            );
          })}
        </View>
        <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel={t('profile.avatarColor')}>
          {AVATAR_COLORS.map((color) => {
            const active = me.avatarColor === color;
            return (
              <Press key={color} accessibilityRole="radio" accessibilityLabel={t(`color.${color}`)} accessibilityState={{ checked: active }} aria-checked={active} feedback="select"
                onPress={() => void run('avatar', () => update({ avatarColor: color }))} style={[styles.pick, active ? { borderColor: colors.primary } : null]}
              >
                <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: AVATAR_COLOR_HEX[color] }} />
              </Press>
            );
          })}
        </View>
      </Section>
      <Txt variant="small" center>{t('settings.publicNote')}</Txt>
    </SettingsPage>
  );
}

const useStyles = makeStyles(() => ({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, padding: 8 },
  pick: { borderRadius: 999, borderWidth: 2.5, borderColor: 'transparent', padding: 3, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
}));

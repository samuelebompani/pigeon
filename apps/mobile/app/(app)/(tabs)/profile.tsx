import React, { useState } from 'react';
import { View } from 'react-native';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { displayName, uploadAvatar, useSettings } from '../../../src/data';
import { column } from '../../../src/home/column';
import { personalLink } from '../../../src/home/links';
import { ShareCard } from '../../../src/home/ShareCard';
import { useI18n } from '../../../src/i18n';
import { PhotoButton } from '../../../src/settings/PhotoButton';
import { useLogout } from '../../../src/settings/useLogout';
import { BottomInset, Button, Header, KeyboardScrollView, ListRow, makeStyles, Screen, Section, Sheet, Txt, UserAvatar, type IconName } from '../../../src/ui';

export default function ProfileScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const styles = useStyles();
  const { me, update, theme } = useSettings();
  const logout = useLogout();
  const [card, setCard] = useState(false);
  if (!me) return null;
  const go = (path: string) => () => router.navigate(path as never);
  const row = (icon: IconName, title: string, path: string, value?: string) => (
    <ListRow icon={icon} title={title} chevron onPress={go(path)} right={value ? <Txt variant="small" numberOfLines={1}>{value}</Txt> : undefined} />
  );
  const link = personalLink(me.username);
  return (
    <Screen maxWidth={640}>
      <Header title={t('profile.title')} large back={false} />
      <KeyboardScrollView contentContainerStyle={[column, { padding: 16, paddingTop: 4, gap: 20 }]}>
        <View style={styles.hero}>
          <PhotoButton size={92} hasPhoto={me.avatarUrl !== null} label={t('settings.photo.title')} onPick={async (file) => update({ avatarMediaId: file ? await uploadAvatar(file) : null })}>
            <UserAvatar user={me} size={92} ring />
          </PhotoButton>
          <Txt variant="title" center style={{ marginTop: 8 }}>{displayName(me)}</Txt>
          <Txt color="muted">@{me.username}</Txt>
          {me.bio ? <Txt center style={{ maxWidth: 380 }}>{me.bio}</Txt> : null}
          <View style={styles.buttons}>
            <Button title={t('settings.edit')} icon="create-outline" variant="secondary" size="sm" onPress={go('/settings/profile')} />
            <Button title={t('settings.myCard')} icon="qr-code-outline" size="sm" variant="pink" onPress={() => setCard(true)} />
          </View>
        </View>
        <Section>
          {row('bookmark-outline', t('profile.bookmarks'), '/bookmarks')}
          {row('lock-closed-outline', t('secret.title'), '/secret')}
        </Section>
        <Section>
          {row('color-palette-outline', t('settings.appearance'), '/settings/appearance', t(`settings.theme.${theme}`))}
          {row('notifications-outline', t('profile.notifications'), '/settings/notifications')}
          {row('eye-off-outline', t('profile.privacy'), '/settings/privacy')}
          {row('shield-checkmark-outline', t('profile.security'), '/settings/security')}
          {row('server-outline', t('settings.data'), '/settings/data')}
        </Section>
        <Section>
          {row('document-text-outline', t('profile.terms'), '/legal')}
          {row('information-circle-outline', t('settings.about'), '/settings/about', Constants.expoConfig?.version)}
          {me.isAdmin ? row('stats-chart-outline', t('admin.title'), '/admin') : null}
        </Section>
        <Section><ListRow icon="log-out-outline" danger title={t('auth.logout')} onPress={() => void logout()} /></Section>
        <BottomInset min={16} />
      </KeyboardScrollView>
      <Sheet visible={card} onClose={() => setCard(false)} title={t('settings.myCard')} maxWidth={420}>
        <ShareCard link={link} title={`@${me.username}`} body={t('home.share.body')} message={t('home.share.message', { username: me.username, url: link })} />
      </Sheet>
    </Screen>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  hero: { alignItems: 'center', gap: 4, padding: 20, borderRadius: radius.xl, backgroundColor: colors.primarySoft },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 10 },
}));

import React, { useCallback, useEffect, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import {
  AVATAR_COLORS,
  AVATAR_IDS,
  normalizeAvatarId,
  type BookmarkItem,
  type SessionPayload,
} from '@pigeon/shared';
import { Screen } from '../../../src/components/Screen';
import { APP_URL } from '../../../src/config';
import { copyInvite, inviteMessage, shareInvite } from '../../../src/share';
import { Avatar } from '../../../src/components/Avatar';
import { Button } from '../../../src/components/Button';
import { Field } from '../../../src/components/Field';
import { KeyboardScrollView } from '../../../src/components/KeyboardScrollView';
import { LangToggle } from '../../../src/components/AuthShell';
import { api } from '../../../src/api';
import { useAuth } from '../../../src/auth';
import { useErrorText, useI18n } from '../../../src/i18n';
import { useToast } from '../../../src/toast';
import { getStoredPushToken, savePushToken } from '../../../src/push';
import { colors, fonts, radius } from '../../../src/theme';
import { formatTime } from '../../../src/format';

export default function ProfileScreen() {
  const router = useRouter();
  const { session, updateUser, logout, deleteAccount, applySession } = useAuth();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const user = session?.user;

  const [username, setUsername] = useState(user?.username ?? '');
  const [savingUsername, setSavingUsername] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [prefBusy, setPrefBusy] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [bookmarksLoaded, setBookmarksLoaded] = useState(false);
  const [bookmarksError, setBookmarksError] = useState<string | null>(null);

  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);

  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    if (user) setUsername(user.username);
  }, [user?.username]);

  useEffect(() => {
    let active = true;
    if (Platform.OS === 'web') {
      setPushEnabled(typeof Notification !== 'undefined' && Notification.permission === 'granted');
      return;
    }
    void getStoredPushToken().then((token) => {
      if (active) setPushEnabled(Boolean(token));
    });
    return () => {
      active = false;
    };
  }, []);

  const loadBookmarks = useCallback(async () => {
    try {
      const { items } = await api<{ items: BookmarkItem[] }>('/api/me/bookmarks');
      setBookmarks(items);
      setBookmarksError(null);
    } catch (err) {
      setBookmarksError(errorText(err));
    } finally {
      setBookmarksLoaded(true);
    }
  }, [errorText]);

  useFocusEffect(
    useCallback(() => {
      void loadBookmarks();
    }, [loadBookmarks]),
  );

  if (!user) return null;

  const saveUsername = async () => {
    const next = username.trim();
    if (!next || next === user.username) return;
    setSavingUsername(true);
    try {
      await updateUser({ username: next });
      setUsername(next);
      showToast(t('profile.usernameUpdated'), { tone: 'success' });
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setSavingUsername(false);
    }
  };

  const saveAvatar = async (patch: { avatarEmoji?: string; avatarColor?: string }) => {
    if (avatarBusy) return;
    setAvatarBusy(true);
    try {
      await updateUser(patch);
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setAvatarBusy(false);
    }
  };

  const togglePref = async (
    field: 'notifyMessages' | 'notifyPigeon' | 'readReceipts',
    value: boolean,
  ) => {
    setPrefBusy(field);
    try {
      await updateUser({ [field]: value });
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setPrefBusy(null);
    }
  };

  const enablePush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      if (Platform.OS === 'web') {
        if (typeof Notification === 'undefined') {
          showToast(t('profile.pushUnavailable'), { tone: 'error' });
          return;
        }
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          showToast(t('profile.pushDenied'), { tone: 'error' });
          return;
        }
        setPushEnabled(true);
        showToast(t('profile.pushEnabled'), { tone: 'success' });
        return;
      }

      // Native: ask for permission and register the Expo push token with the server.
      if (!Device.isDevice) {
        showToast(t('profile.pushMobileOnly'), { tone: 'error' });
        return;
      }
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('default', {
          name: 'Pigeon',
          importance: Notifications.AndroidImportance.HIGH,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#4a6b83',
        });
      }
      const existing = await Notifications.getPermissionsAsync();
      let status = existing.status;
      if (status !== 'granted') {
        const requested = await Notifications.requestPermissionsAsync();
        status = requested.status;
      }
      if (status !== 'granted') {
        showToast(t('profile.pushDenied'), { tone: 'error' });
        return;
      }
      const projectId =
        Constants.expoConfig?.extra?.eas?.projectId ??
        (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId;
      if (!projectId) {
        showToast(t('profile.pushNeedsBuild'), { tone: 'error' });
        return;
      }
      const token = await Notifications.getExpoPushTokenAsync({ projectId });
      await savePushToken(token.data);
      setPushEnabled(true);
      showToast(t('profile.pushEnabled'), { tone: 'success' });
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setPushBusy(false);
    }
  };

  const submitPassword = async () => {
    if (savingPassword) return;
    if (!currentPassword || !newPassword) {
      setPasswordError(t('error.auth.missing_credentials'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(t('auth.passwordsMismatch'));
      return;
    }
    setSavingPassword(true);
    setPasswordError(null);
    try {
      const payload = await api<SessionPayload>('/api/me/password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      await applySession(payload);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast(t('profile.passwordUpdated'), { tone: 'success' });
    } catch (err) {
      setPasswordError(errorText(err));
    } finally {
      setSavingPassword(false);
    }
  };

  const confirmDelete = async () => {
    if (deleting) return;
    if (!deletePassword) {
      showToast(t('error.auth.password_wrong'), { tone: 'error' });
      return;
    }
    setDeleting(true);
    try {
      await deleteAccount(deletePassword);
      showToast(t('profile.accountDeleted'), { tone: 'success' });
      router.replace('/login' as never);
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setDeleting(false);
    }
  };

  const doLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      router.replace('/login' as never);
    } finally {
      setLoggingOut(false);
    }
  };

  const shareProfile = async () => {
    try {
      const outcome = await shareInvite(inviteMessage(t, user.username), t('profile.shareTitle'));
      if (outcome === 'copied') showToast(t('profile.inviteCopied'), { tone: 'success' });
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    }
  };

  const copyProfileInvite = async () => {
    try {
      await copyInvite(inviteMessage(t, user.username));
      showToast(t('profile.inviteCopied'), { tone: 'success' });
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    }
  };

  return (
    <Screen>
      <KeyboardScrollView keyboardInputOffset={72} contentContainerStyle={styles.scroll}>
        <View style={styles.topBar}>
          <Text style={styles.title}>{t('profile.title')}</Text>
          <LangToggle />
        </View>

        {/* Identity */}
        <View style={styles.identity}>
          <Avatar emoji={user.avatarEmoji} color={user.avatarColor} size={72} ring />
          <View style={{ flex: 1 }}>
            <Text style={styles.identityName}>{user.username}</Text>
            <Text style={styles.mutedSmall}>{t('brand.tag')}</Text>
          </View>
        </View>

        {/* Invite */}
        <View style={styles.inviteCard}>
          <View style={styles.inviteHeader}>
            <View style={styles.inviteIcon}>
              <Ionicons name="share-social-outline" size={18} color={colors.primaryDeep} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.inviteTitle}>{t('profile.shareTitle')}</Text>
              <Text style={styles.mutedSmall}>{t('profile.shareHint')}</Text>
            </View>
          </View>
          <View style={styles.invitePreview}>
            <Text style={styles.invitePreviewText} numberOfLines={1}>
              @{user.username} · {APP_URL}
            </Text>
          </View>
          <View style={styles.inviteButtons}>
            <Button
              title={t('profile.shareButton')}
              size="sm"
              onPress={() => void shareProfile()}
              style={{ flex: 1 }}
              left={<Ionicons name="share-social-outline" size={16} color={colors.white} />}
            />
            <Button
              title={t('profile.copyInvite')}
              size="sm"
              variant="secondary"
              onPress={() => void copyProfileInvite()}
              style={{ flex: 1 }}
              left={<Ionicons name="copy-outline" size={16} color={colors.textStrong} />}
            />
          </View>
        </View>

        {/* Admin dashboard link (only for administrators) */}
        {user.isAdmin ? (
          <Pressable
            onPress={() => router.push('/admin' as never)}
            style={({ pressed }) => [styles.adminCard, pressed ? { backgroundColor: colors.primarySoft } : null]}
            accessibilityRole="button"
            accessibilityLabel={t('admin.title')}
          >
            <View style={styles.adminIcon}>
              <Ionicons name="shield-checkmark-outline" size={20} color={colors.primaryDeep} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.adminTitle}>{t('admin.title')}</Text>
              <Text style={styles.mutedSmall} numberOfLines={1}>
                {t('admin.subtitle')}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </Pressable>
        ) : null}

        {/* Account */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t('profile.account')}</Text>
          <View style={styles.fieldRow}>
            <View style={{ flex: 1 }}>
              <Field
                label={t('profile.changeUsername')}
                value={username}
                onChangeText={setUsername}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={20}
              />
            </View>
            <Button
              title={t('common.save')}
              size="sm"
              loading={savingUsername}
              disabled={username.trim() === user.username || username.trim() === ''}
              onPress={saveUsername}
              style={{ marginTop: 22 }}
            />
          </View>

          <Text style={styles.subLabel}>{t('profile.avatar')}</Text>
          <View style={styles.wrap}>
            {AVATAR_IDS.map((id) => {
              const active = normalizeAvatarId(user.avatarEmoji) === id;
              return (
                <Pressable
                  key={id}
                  onPress={() => saveAvatar({ avatarEmoji: id })}
                  disabled={avatarBusy}
                  style={[styles.emojiChip, active ? styles.emojiChipActive : null]}
                  accessibilityRole="button"
                  accessibilityLabel={t(`avatar.${id}`)}
                  accessibilityState={{ selected: active }}
                >
                  <Avatar emoji={id} color={user.avatarColor} size={34} />
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.subLabel}>{t('profile.avatarColor')}</Text>
          <View style={styles.wrap}>
            {AVATAR_COLORS.map((color) => {
              const active = user.avatarColor === color;
              return (
                <Pressable
                  key={color}
                  onPress={() => saveAvatar({ avatarColor: color })}
                  disabled={avatarBusy}
                  style={[styles.colorChip, active ? styles.colorChipActive : null]}
                  accessibilityRole="button"
                  accessibilityLabel={t(`color.${color}`)}
                  accessibilityState={{ selected: active }}
                >
                  <Avatar emoji={user.avatarEmoji} color={color} size={30} />
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.subLabel}>{t('profile.language')}</Text>
          <View style={styles.wrap}>
            {(['it', 'en'] as const).map((code) => {
              const active = locale === code;
              return (
                <Pressable
                  key={code}
                  onPress={() => updateUser({ locale: code }).catch((err) => showToast(errorText(err), { tone: 'error' }))}
                  style={[styles.pill, active ? styles.pillActive : null]}
                  accessibilityRole="button"
                >
                  <Text style={[styles.pillText, active ? styles.pillTextActive : null]}>
                    {code === 'it' ? 'Italiano' : 'English'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Notifications & privacy */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t('profile.notifications')}</Text>

          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>{t('profile.notifyMessages')}</Text>
            <Switch
              value={user.notifyMessages}
              disabled={prefBusy !== null}
              onValueChange={(value) => togglePref('notifyMessages', value)}
              trackColor={{ false: colors.surface3, true: colors.primary }}
              thumbColor={colors.surface}
            />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>{t('profile.notifyPigeon')}</Text>
            <Switch
              value={user.notifyPigeon}
              disabled={prefBusy !== null}
              onValueChange={(value) => togglePref('notifyPigeon', value)}
              trackColor={{ false: colors.surface3, true: colors.primary }}
              thumbColor={colors.surface}
            />
          </View>

          <Button
            title={pushEnabled ? t('profile.pushEnabled') : t('profile.enablePush')}
            variant={pushEnabled ? 'soft' : 'primary'}
            size="sm"
            loading={pushBusy}
            disabled={pushEnabled}
            onPress={enablePush}
            fullWidth
          />
          <Text style={styles.mutedSmall}>
            {Platform.OS === 'web' ? t('profile.pushWebHint') : t('profile.pushMobileOnly')}
          </Text>

          <Text style={[styles.subLabel, { marginTop: 8 }]}>{t('profile.privacy')}</Text>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>{t('profile.readReceipts')}</Text>
            <Switch
              value={user.readReceipts}
              disabled={prefBusy !== null}
              onValueChange={(value) => togglePref('readReceipts', value)}
              trackColor={{ false: colors.surface3, true: colors.primary }}
              thumbColor={colors.surface}
            />
          </View>
          <Text style={styles.mutedSmall}>{t('profile.readReceiptsNote')}</Text>
        </View>

        {/* Bookmarks */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t('profile.bookmarks')}</Text>
          {!bookmarksLoaded ? (
            <Text style={styles.mutedSmall}>{t('common.loading')}</Text>
          ) : bookmarksError ? (
            <View style={{ gap: 6, alignItems: 'flex-start' }}>
              <Text style={[styles.mutedSmall, { color: colors.red }]}>{bookmarksError}</Text>
              <Button title={t('common.retry')} size="sm" variant="secondary" onPress={() => void loadBookmarks()} />
            </View>
          ) : bookmarks.length === 0 ? (
            <Text style={styles.mutedSmall}>{t('profile.bookmarksEmpty')}</Text>
          ) : (
            bookmarks.map((item) => (
              <Pressable
                key={item.message.id}
                onPress={() => router.push(`/chat/${item.chatId}` as never)}
                style={styles.bookmarkRow}
                accessibilityRole="button"
              >
                <Avatar emoji={item.partner.avatarEmoji} color={item.partner.avatarColor} size={34} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={styles.bookmarkTop}>
                    <Text style={styles.bookmarkName}>{item.partner.username}</Text>
                    <Text style={styles.bookmarkTime}>{formatTime(item.message.createdAt)}</Text>
                  </View>
                  <Text style={styles.bookmarkText} numberOfLines={2}>
                    {item.message.sticker ? `🕊️ ${t(`sticker.${item.message.sticker}`)}` : item.message.content}
                  </Text>
                </View>
              </Pressable>
            ))
          )}
        </View>

        {/* Security */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t('profile.security')}</Text>
          <Text style={styles.subLabel}>{t('profile.changePassword')}</Text>
          <Field
            label={t('profile.currentPassword')}
            value={currentPassword}
            onChangeText={setCurrentPassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="current-password"
          />
          <Field
            label={t('profile.newPassword')}
            value={newPassword}
            onChangeText={setNewPassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
          />
          <Field
            label={t('auth.confirmPassword')}
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            secureTextEntry
            autoCapitalize="none"
            error={passwordError}
          />
          <Button
            title={t('profile.changePassword')}
            variant="secondary"
            loading={savingPassword}
            onPress={submitPassword}
            fullWidth
          />
        </View>

        {/* Danger zone */}
        <View style={[styles.card, styles.dangerCard]}>
          <Text style={[styles.cardTitle, { color: colors.red }]}>{t('profile.dangerZone')}</Text>
          <Text style={styles.mutedSmall}>{t('profile.deleteWarning')}</Text>
          {deleteOpen ? (
            <>
              <Field
                label={t('auth.password')}
                value={deletePassword}
                onChangeText={setDeletePassword}
                secureTextEntry
                autoCapitalize="none"
              />
              <View style={styles.rowButtons}>
                <Button
                  title={t('common.cancel')}
                  variant="ghost"
                  size="sm"
                  onPress={() => {
                    setDeleteOpen(false);
                    setDeletePassword('');
                  }}
                />
                <Button
                  title={t('profile.deleteConfirm')}
                  variant="danger"
                  size="sm"
                  loading={deleting}
                  onPress={confirmDelete}
                />
              </View>
            </>
          ) : (
            <Button
              title={t('profile.dangerZone')}
              variant="danger"
              onPress={() => setDeleteOpen(true)}
              fullWidth
            />
          )}
        </View>

        <Button
          title={t('auth.logout')}
          variant="secondary"
          size="lg"
          loading={loggingOut}
          onPress={doLogout}
          fullWidth
          left={<Ionicons name="log-out-outline" size={18} color={colors.textStrong} />}
        />
        <View style={{ height: 24 }} />
      </KeyboardScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 16, paddingBottom: 30, gap: 14 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: fonts.display, fontSize: 24, color: colors.textStrong, letterSpacing: -0.3 },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
  },
  identityName: { fontFamily: fonts.displayBold, fontSize: 22, color: colors.textStrong },
  inviteCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 10,
  },
  inviteHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  inviteIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  inviteTitle: { fontFamily: fonts.display, fontSize: 16, color: colors.textStrong },
  invitePreview: {
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  invitePreviewText: { fontFamily: fonts.mono, fontSize: 12, color: colors.text },
  inviteButtons: { flexDirection: 'row', gap: 8 },
  adminCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  adminIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  adminTitle: { fontFamily: fonts.display, fontSize: 16, color: colors.textStrong },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 10,
  },
  dangerCard: { borderColor: `${colors.red}44`, backgroundColor: '#fffaf9' },
  cardTitle: { fontFamily: fonts.display, fontSize: 17, color: colors.textStrong },
  subLabel: {
    fontFamily: fonts.mono,
    fontSize: 11,
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: 4,
  },
  fieldRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  emojiChip: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface2,
  },
  emojiChipActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  colorChip: {
    padding: 3,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  colorChipActive: { borderColor: colors.primary },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { fontFamily: fonts.medium, fontSize: 13, color: colors.text },
  pillTextActive: { color: colors.white },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  switchLabel: { fontFamily: fonts.medium, fontSize: 14, color: colors.textStrong, flex: 1 },
  mutedSmall: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.muted, lineHeight: 18 },
  bookmarkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  bookmarkTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  bookmarkName: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.textStrong },
  bookmarkTime: { fontFamily: fonts.mono, fontSize: 10.5, color: colors.faint },
  bookmarkText: { fontFamily: fonts.regular, fontSize: 13.5, color: colors.text, lineHeight: 19 },
  rowButtons: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end' },
});

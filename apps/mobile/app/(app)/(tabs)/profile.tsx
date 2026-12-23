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
import * as Clipboard from 'expo-clipboard';
import {
  AVATAR_COLORS,
  AVATAR_IDS,
  normalizeAvatarId,
  type BookmarkItem,
  type Me,
  type RecoveryCodesPayload,
  type RecoveryCodesStatus,
  type SessionInfo,
  type SessionPayload,
} from '@pigeon/shared';
import { Screen } from '../../../src/components/Screen';
import { APP_URL } from '../../../src/config';
import { copyInvite, inviteMessage, shareInvite } from '../../../src/share';
import { Avatar } from '../../../src/components/Avatar';
import { Button } from '../../../src/components/Button';
import { Field } from '../../../src/components/Field';
import { KeyboardScrollView } from '../../../src/components/KeyboardScrollView';
import { RecoveryCodeList } from '../../../src/components/RecoveryCodeList';
import { Sheet } from '../../../src/components/Sheet';
import { LangToggle } from '../../../src/components/AuthShell';
import { api, getApiSession } from '../../../src/api';
import { useAuth } from '../../../src/auth';
import { useErrorText, useI18n } from '../../../src/i18n';
import { useToast } from '../../../src/toast';
import { enablePushOnDevice, getStoredPushToken } from '../../../src/push';
import { colors, fonts, radius, shadow } from '../../../src/theme';
import { formatTime, formatListTime } from '../../../src/format';

/** Short human label for a stored user-agent string ("Chrome · Linux"). */
function deviceLabel(userAgent: string, fallback: string): string {
  if (!userAgent) return fallback;
  const os = /Android/i.test(userAgent)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(userAgent)
      ? 'iOS'
      : /Windows/i.test(userAgent)
        ? 'Windows'
        : /Macintosh|Mac OS X/i.test(userAgent)
          ? 'macOS'
          : /Linux/i.test(userAgent)
            ? 'Linux'
            : '';
  const client = /Edg\//i.test(userAgent)
    ? 'Edge'
    : /Chrome\//i.test(userAgent)
      ? 'Chrome'
      : /Firefox\//i.test(userAgent)
        ? 'Firefox'
        : /Safari\//i.test(userAgent)
          ? 'Safari'
          : /okhttp|Dart|CFNetwork|Expo/i.test(userAgent)
            ? 'App Pigeon'
            : '';
  return [client, os].filter(Boolean).join(' · ') || userAgent.slice(0, 40);
}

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

  const [emailOpen, setEmailOpen] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);

  const [termsBusy, setTermsBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [sessionBusy, setSessionBusy] = useState<number | 'others' | null>(null);

  const [recoveryStatus, setRecoveryStatus] = useState<RecoveryCodesStatus | null>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [newRecoveryCodes, setNewRecoveryCodes] = useState<string[] | null>(null);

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

  const loadRecoveryStatus = useCallback(async () => {
    try {
      const status = await api<RecoveryCodesStatus>('/api/me/recovery-codes');
      setRecoveryStatus(status);
    } catch {
      // non-blocking: the security section still works without the count
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadBookmarks();
      void loadRecoveryStatus();
    }, [loadBookmarks, loadRecoveryStatus]),
  );

  const openEmailSheet = () => {
    setRecoveryEmail(user?.email ?? '');
    setEmailPassword('');
    setEmailError(null);
    setEmailOpen(true);
  };

  const closeEmailSheet = () => {
    setEmailOpen(false);
    setEmailPassword('');
    setEmailError(null);
  };

  const updateRecoveryEmail = async () => {
    if (emailBusy) return;
    if (!emailPassword) {
      setEmailError(t('error.auth.missing_credentials'));
      return;
    }
    setEmailBusy(true);
    setEmailError(null);
    try {
      const payload = await api<{ user: Me }>('/api/me/email', {
        method: 'POST',
        body: { email: recoveryEmail.trim(), password: emailPassword },
      });
      const current = getApiSession() ?? session;
      if (current) await applySession({ ...current, user: payload.user });
      showToast(t('profile.recoveryEmailUpdated'), { tone: 'success' });
      setEmailOpen(false);
      setEmailPassword('');
      setEmailError(null);
    } catch (err) {
      setEmailError(errorText(err));
    } finally {
      setEmailBusy(false);
    }
  };

  const acceptTerms = async () => {
    if (termsBusy) return;
    setTermsBusy(true);
    try {
      const payload = await api<{ user: Me }>('/api/me/terms', {
        method: 'POST',
        body: { accept: true },
      });
      const current = getApiSession() ?? session;
      if (current) await applySession({ ...current, user: payload.user });
      showToast(t('profile.termsAccepted'), { tone: 'success' });
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setTermsBusy(false);
    }
  };

  const openSessionsSheet = async () => {
    setSessionsOpen(true);
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const { sessions: list } = await api<{ sessions: SessionInfo[] }>('/api/me/sessions');
      setSessions(list);
    } catch (err) {
      setSessionsError(errorText(err));
    } finally {
      setSessionsLoading(false);
    }
  };

  const revokeSession = async (id: number) => {
    if (sessionBusy !== null) return;
    setSessionBusy(id);
    try {
      const result = await api<{ ok: boolean; current: boolean }>(`/api/me/sessions/${id}`, {
        method: 'DELETE',
      });
      if (result.current) {
        setSessionsOpen(false);
        await logout();
        router.replace('/login' as never);
        return;
      }
      setSessions((prev) => prev.filter((s) => s.id !== id));
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setSessionBusy(null);
    }
  };

  const revokeOtherSessions = async () => {
    if (sessionBusy !== null) return;
    setSessionBusy('others');
    try {
      await api('/api/me/sessions/revoke-others', { method: 'POST' });
      setSessions((prev) => prev.filter((s) => s.current));
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setSessionBusy(null);
    }
  };

  const exportData = async () => {
    if (exportBusy) return;
    setExportBusy(true);
    try {
      const data = await api<Record<string, unknown>>('/api/me/export');
      const json = JSON.stringify(data, null, 2);
      if (Platform.OS === 'web') {
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `pigeon-export-${user?.username ?? 'account'}.json`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        await Clipboard.setStringAsync(json);
        showToast(t('profile.exportCopied'), { tone: 'success' });
      }
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setExportBusy(false);
    }
  };

  const openRecoverySheet = () => {
    setRecoveryPassword('');
    setRecoveryError(null);
    setNewRecoveryCodes(null);
    setRecoveryOpen(true);
  };

  const closeRecoverySheet = () => {
    setRecoveryOpen(false);
    setRecoveryPassword('');
    setRecoveryError(null);
    setNewRecoveryCodes(null);
  };

  const generateRecoveryCodes = async () => {
    if (recoveryBusy) return;
    if (!recoveryPassword) {
      setRecoveryError(t('error.auth.missing_credentials'));
      return;
    }
    setRecoveryBusy(true);
    setRecoveryError(null);
    try {
      const payload = await api<RecoveryCodesPayload>('/api/me/recovery-codes', {
        method: 'POST',
        body: { password: recoveryPassword },
      });
      setNewRecoveryCodes(payload.codes);
      setRecoveryStatus({ total: payload.total, remaining: payload.remaining, createdAt: payload.createdAt });
      setRecoveryPassword('');
    } catch (err) {
      setRecoveryError(errorText(err));
    } finally {
      setRecoveryBusy(false);
    }
  };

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
    field: 'notifyMessages' | 'notifyPigeon' | 'readReceipts' | 'showLastSeen',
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
      const result = await enablePushOnDevice();
      if (result === 'enabled') {
        setPushEnabled(true);
        showToast(t('profile.pushEnabled'), { tone: 'success' });
      } else if (result === 'denied') {
        showToast(t('profile.pushDenied'), { tone: 'error' });
      } else {
        showToast(t('profile.pushMobileOnly'), { tone: 'error' });
      }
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
    <Screen floating={false}>
      <KeyboardScrollView keyboardInputOffset={72} contentContainerStyle={styles.scroll}>
        <View style={styles.topBar}>
          <Text style={styles.title}>{t('profile.title')}</Text>
          <LangToggle />
        </View>

        {/* Identity */}
        <View style={styles.identity}>
          <View pointerEvents="none" style={styles.identityGlow} />
          <Avatar emoji={user.avatarEmoji} color={user.avatarColor} size={76} ring />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.identityName} numberOfLines={1}>{user.username}</Text>
            <Text style={styles.identityTag}>{t('brand.tag')}</Text>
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
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>{t('profile.lastSeen')}</Text>
            <Switch
              value={user.showLastSeen}
              disabled={prefBusy !== null}
              onValueChange={(value) => togglePref('showLastSeen', value)}
              trackColor={{ false: colors.surface3, true: colors.primary }}
              thumbColor={colors.surface}
            />
          </View>
          <Text style={styles.mutedSmall}>{t('profile.lastSeenNote')}</Text>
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

          {user.needsTermsAcceptance ? (
            <View style={[styles.recoveryBox, styles.termsBox]}>
              <Text style={styles.recoveryTitle}>{t('profile.terms')}</Text>
              <Text style={styles.mutedSmall}>{t('profile.termsOutdated')}</Text>
              <Button
                title={t('profile.termsAccept')}
                size="sm"
                loading={termsBusy}
                onPress={() => void acceptTerms()}
                fullWidth
              />
            </View>
          ) : null}

          <View style={styles.recoveryBox}>
            <View style={styles.recoveryHead}>
              <View style={styles.recoveryIcon}>
                <Ionicons name="mail-outline" size={18} color={colors.primaryDeep} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.recoveryTitle}>{t('profile.recoveryEmail')}</Text>
                <Text
                  style={[
                    styles.recoveryState,
                    user.email ? styles.recoveryStateOk : styles.recoveryStateWarn,
                  ]}
                  numberOfLines={1}
                >
                  {user.email ?? t('profile.recoveryEmailNone')}
                </Text>
              </View>
            </View>
            <Text style={styles.mutedSmall}>{t('profile.recoveryEmailHint')}</Text>
            <Button
              title={user.email ? t('profile.recoveryEmailChange') : t('profile.recoveryEmailSet')}
              variant={user.email ? 'secondary' : 'primary'}
              size="sm"
              onPress={openEmailSheet}
              fullWidth
            />
          </View>

          <View style={styles.recoveryBox}>
            <View style={styles.recoveryHead}>
              <View style={styles.recoveryIcon}>
                <Ionicons name="key-outline" size={18} color={colors.primaryDeep} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.recoveryTitle}>{t('profile.recoveryCodes')}</Text>
                <Text
                  style={[
                    styles.recoveryState,
                    recoveryStatus && recoveryStatus.remaining > 0
                      ? styles.recoveryStateOk
                      : styles.recoveryStateWarn,
                  ]}
                >
                  {recoveryStatus === null
                    ? t('common.loading')
                    : recoveryStatus.total > 0
                      ? t('profile.recoveryRemaining', {
                          remaining: recoveryStatus.remaining,
                          total: recoveryStatus.total,
                        })
                      : t('profile.recoveryNone')}
                </Text>
              </View>
            </View>
            <Text style={styles.mutedSmall}>{t('profile.recoveryHint')}</Text>
            <Button
              title={
                recoveryStatus && recoveryStatus.total > 0
                  ? t('profile.recoveryRegenerate')
                  : t('profile.recoveryGenerate')
              }
              variant={recoveryStatus && recoveryStatus.remaining > 0 ? 'secondary' : 'primary'}
              size="sm"
              onPress={openRecoverySheet}
              fullWidth
            />
          </View>

          <View style={styles.recoveryBox}>
            <View style={styles.recoveryHead}>
              <View style={styles.recoveryIcon}>
                <Ionicons name="phone-portrait-outline" size={18} color={colors.primaryDeep} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.recoveryTitle}>{t('profile.sessions')}</Text>
                <Text style={styles.mutedSmall}>{t('profile.sessionsHint')}</Text>
              </View>
            </View>
            <Button
              title={t('profile.sessionsOpen')}
              variant="secondary"
              size="sm"
              onPress={() => void openSessionsSheet()}
              fullWidth
            />
          </View>

          <View style={styles.recoveryBox}>
            <View style={styles.recoveryHead}>
              <View style={styles.recoveryIcon}>
                <Ionicons name="download-outline" size={18} color={colors.primaryDeep} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.recoveryTitle}>{t('profile.exportData')}</Text>
                <Text style={styles.mutedSmall}>{t('profile.exportHint')}</Text>
              </View>
            </View>
            <Button
              title={t('profile.exportData')}
              variant="secondary"
              size="sm"
              loading={exportBusy}
              onPress={() => void exportData()}
              fullWidth
            />
          </View>

          <Button
            title={t('profile.terms')}
            variant="ghost"
            size="sm"
            onPress={() => router.push('/legal' as never)}
            left={<Ionicons name="document-text-outline" size={16} color={colors.textStrong} />}
            fullWidth
          />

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

      <Sheet visible={emailOpen} onClose={closeEmailSheet} title={t('profile.recoveryEmail')}>
        <View style={{ gap: 10 }}>
          <Text style={styles.mutedSmall}>{t('profile.recoveryEmailPrompt')}</Text>
          <Field
            label={t('auth.email')}
            value={recoveryEmail}
            onChangeText={setRecoveryEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            autoComplete="email"
            placeholder="nome@esempio.it"
          />
          <Field
            label={t('profile.currentPassword')}
            value={emailPassword}
            onChangeText={setEmailPassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="current-password"
            error={emailError}
            onSubmitEditing={() => void updateRecoveryEmail()}
          />
          <Button title={t('common.save')} onPress={() => void updateRecoveryEmail()} loading={emailBusy} fullWidth />
        </View>
      </Sheet>

      <Sheet visible={sessionsOpen} onClose={() => setSessionsOpen(false)} title={t('profile.sessions')}>
        <View style={{ gap: 12 }}>
          {sessionsLoading ? (
            <Text style={styles.mutedSmall}>{t('common.loading')}</Text>
          ) : sessionsError ? (
            <Text style={[styles.mutedSmall, { color: colors.red }]}>{sessionsError}</Text>
          ) : sessions.length === 0 ? (
            <Text style={styles.mutedSmall}>{t('profile.sessionsEmpty')}</Text>
          ) : (
            sessions.map((item) => (
              <View key={item.id} style={styles.sessionRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={styles.sessionTop}>
                    <Text style={styles.sessionName} numberOfLines={1}>
                      {deviceLabel(item.userAgent, t('profile.sessionsDevice'))}
                    </Text>
                    {item.current ? (
                      <Text style={styles.sessionCurrent}>{t('profile.sessionsCurrent')}</Text>
                    ) : null}
                  </View>
                  <Text style={styles.sessionDate}>
                    {t('profile.sessionsLastUsed', { when: formatListTime(item.lastUsedAt, locale) })}
                  </Text>
                </View>
                {!item.current ? (
                  <Pressable
                    onPress={() => void revokeSession(item.id)}
                    disabled={sessionBusy !== null}
                    accessibilityRole="button"
                  >
                    <Text style={styles.sessionRevoke}>{t('profile.sessionsRevoke')}</Text>
                  </Pressable>
                ) : null}
              </View>
            ))
          )}
          {sessions.filter((s) => !s.current).length > 0 ? (
            <Button
              title={t('profile.sessionsRevokeOthers')}
              variant="secondary"
              loading={sessionBusy === 'others'}
              onPress={() => void revokeOtherSessions()}
              fullWidth
            />
          ) : null}
        </View>
      </Sheet>

      <Sheet visible={recoveryOpen} onClose={closeRecoverySheet} title={t('profile.recoveryCodes')}>
        {newRecoveryCodes ? (
          <View style={{ gap: 12 }}>
            <Text style={styles.recoverySheetTitle}>{t('auth.recoveryKit.title')}</Text>
            <Text style={styles.mutedSmall}>{t('profile.recoveryNewCodesHint')}</Text>
            <RecoveryCodeList codes={newRecoveryCodes} />
            <Button title={t('profile.recoveryDone')} onPress={closeRecoverySheet} fullWidth />
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            <Text style={styles.mutedSmall}>{t('profile.recoveryPasswordPrompt')}</Text>
            <Field
              label={t('profile.currentPassword')}
              value={recoveryPassword}
              onChangeText={setRecoveryPassword}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="current-password"
              error={recoveryError}
              onSubmitEditing={() => void generateRecoveryCodes()}
            />
            <Button
              title={
                recoveryStatus && recoveryStatus.total > 0
                  ? t('profile.recoveryRegenerate')
                  : t('profile.recoveryGenerate')
              }
              onPress={() => void generateRecoveryCodes()}
              loading={recoveryBusy}
              fullWidth
            />
          </View>
        )}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 18, paddingBottom: 34, gap: 16 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: fonts.displayBold, fontSize: 28, color: colors.textStrong, letterSpacing: -0.6 },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.ink,
    borderRadius: 30,
    padding: 18,
    overflow: 'hidden',
    ...shadow.md,
  },
  identityGlow: {
    position: 'absolute',
    top: -70,
    right: -40,
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: '#0E7490',
    opacity: 0.55,
  },
  identityName: { fontFamily: fonts.displayBold, fontSize: 24, color: colors.white, letterSpacing: -0.4 },
  identityTag: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: 'rgba(255,255,255,0.68)',
    textTransform: 'uppercase',
    letterSpacing: 0.9,
    marginTop: 3,
  },
  inviteCard: {
    backgroundColor: colors.surface,
    borderRadius: 28,
    padding: 18,
    gap: 11,
    ...shadow.sm,
  },
  inviteHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  inviteIcon: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  inviteTitle: { fontFamily: fonts.displayBold, fontSize: 17, color: colors.textStrong, letterSpacing: -0.2 },
  invitePreview: {
    backgroundColor: colors.surface2,
    borderRadius: radius.full,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  invitePreviewText: { fontFamily: fonts.mono, fontSize: 12, color: colors.text },
  inviteButtons: { flexDirection: 'row', gap: 8 },
  adminCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: 24,
    paddingVertical: 14,
    paddingHorizontal: 16,
    ...shadow.sm,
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
    borderRadius: 28,
    padding: 18,
    gap: 11,
    ...shadow.sm,
  },
  dangerCard: { backgroundColor: colors.redSoft },
  cardTitle: { fontFamily: fonts.displayBold, fontSize: 18, color: colors.textStrong, letterSpacing: -0.3 },
  recoveryBox: {
    backgroundColor: colors.surface2,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 9,
  },
  termsBox: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  sessionTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sessionName: { fontFamily: fonts.semibold, fontSize: 14, color: colors.textStrong, flexShrink: 1 },
  sessionCurrent: {
    fontFamily: fonts.medium,
    fontSize: 10.5,
    color: colors.primaryDeep,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  sessionDate: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted, marginTop: 2 },
  sessionRevoke: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.red },
  recoveryHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  recoveryIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  recoveryTitle: { fontFamily: fonts.semibold, fontSize: 14, color: colors.textStrong },
  recoveryState: { fontFamily: fonts.mono, fontSize: 10.5, marginTop: 2 },
  recoveryStateOk: { color: colors.greenStrong },
  recoveryStateWarn: { color: colors.red },
  recoverySheetTitle: { fontFamily: fonts.display, fontSize: 17, color: colors.textStrong },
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
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'transparent',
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

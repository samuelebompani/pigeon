import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { isValidEmail, type RecoveryCodesStatus, type SessionInfo } from '@pigeon/shared';
import { FormArea } from '../../../src/components/AuthShell';
import { RecoveryCodeList } from '../../../src/components/RecoveryCodeList';
import { useSettings } from '../../../src/data';
import { formatLastSeen } from '../../../src/format';
import { useAction } from '../../../src/home/useAction';
import { useErrorText, useI18n } from '../../../src/i18n';
import { account, useAccount } from '../../../src/settings/account';
import { deviceLabel, fieldOf, isPhoneAgent, isValidPassword, type FieldErrors } from '../../../src/settings/logic';
import { SettingsPage } from '../../../src/settings/SettingsPage';
import { Badge, Button, Field, ListRow, Section, Sheet, SkeletonRows, Txt, useDialog, useToast } from '../../../src/ui';

type Form = 'password' | 'email' | 'codes' | null;

export default function SecurityScreen() {
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const dialog = useDialog();
  const { me } = useSettings();
  const { changePassword, changeEmail } = useAccount();
  const { busy, run } = useAction();
  const [form, setForm] = useState<Form>(null);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [status, setStatus] = useState<RecoveryCodesStatus | null>(null);
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const load = useCallback(async () => {
    setFailed(null);
    try {
      const [recovery, devices] = await Promise.all([account.recoveryCodes(), account.sessions()]);
      setStatus(recovery);
      setSessions(devices);
    } catch (error) {
      setFailed(error);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const open = (next: Form) => {
    setCurrent('');
    setPassword('');
    setEmail(me?.email ?? '');
    setErrors({});
    setCodes(null);
    setForm(next);
  };
  const submit = async () => {
    const wrong: FieldErrors = {
      ...(current ? {} : { currentPassword: t('settings.security.needPassword') }),
      ...(form === 'password' && !isValidPassword(password) ? { password: t('error.auth.password_invalid') } : {}),
      ...(form === 'email' && email.trim() && !isValidEmail(email) ? { email: t('error.auth.email_invalid') } : {}),
    };
    setErrors(wrong);
    if (Object.keys(wrong).length > 0 || saving) return;
    setSaving(true);
    try {
      if (form === 'codes') setCodes((await account.newRecoveryCodes(current)).codes);
      else {
        if (form === 'password') await changePassword(current, password);
        else await changeEmail(email.trim(), current);
        showToast(t(form === 'password' ? 'profile.passwordUpdated' : 'profile.recoveryEmailUpdated'), { tone: 'success' });
        setForm(null);
      }
      void load();
    } catch (error) {
      setErrors({ [fieldOf(error)]: errorText(error) });
    } finally {
      setSaving(false);
    }
  };
  const revoke = async (session: SessionInfo) => {
    if (await dialog.confirm({ title: t('settings.devices.revokeTitle', { device: deviceLabel(session.userAgent) }), body: t('settings.devices.revokeBody'), confirmLabel: t('settings.devices.revokeOk'), danger: true })) {
      if (await run('revoke', () => account.revokeSession(session.id), t('settings.devices.revoked'))) void load();
    }
  };
  const revokeOthers = async () => {
    if (await dialog.confirm({ title: t('secret.othersTitle'), body: t('secret.othersBody'), confirmLabel: t('auth.logout'), danger: true })) {
      if (await run('others', account.revokeOthers, t('settings.devices.revoked'))) void load();
    }
  };
  if (!me) return null;
  const currentField = (
    <Field
      label={t('profile.currentPassword')} value={current} onChangeText={setCurrent} secureTextEntry autoCapitalize="none" autoComplete="current-password" testID="current-password"
      error={errors.currentPassword} returnKeyType={form === 'password' ? 'next' : 'go'} onSubmitEditing={form === 'password' ? undefined : () => void submit()}
    />
  );
  const title = form === 'password' ? t('profile.changePassword') : form === 'email' ? t('profile.recoveryEmail') : t('profile.recoveryCodes');
  return (
    <SettingsPage title={t('profile.security')}>
      <Section title={t('settings.security.access')}>
        <ListRow icon="key-outline" title={t('profile.changePassword')} chevron onPress={() => open('password')} />
        <ListRow
          icon="mail-outline" title={t('profile.recoveryEmail')} subtitle={me.email ?? t('profile.recoveryEmailNone')} chevron onPress={() => open('email')}
          right={me.email ? null : <Badge label={t('settings.security.missing')} tone="beak" />}
        />
        <ListRow
          icon="document-lock-outline" title={t('profile.recoveryCodes')} chevron onPress={() => open('codes')}
          subtitle={status ? (status.total ? t('profile.recoveryRemaining', { remaining: status.remaining, total: status.total }) : t('profile.recoveryNone')) : ' '}
        />
      </Section>
      <Section title={t('profile.sessions')} footer={t('settings.devices.hint')}>
        {failed ? <ListRow icon="refresh" title={t('common.retry')} subtitle={errorText(failed)} onPress={() => void load()} />
          : !sessions ? <SkeletonRows count={2} />
            : sessions.map((session) => (
              <ListRow
                key={session.id} icon={isPhoneAgent(session.userAgent) ? 'phone-portrait-outline' : 'laptop-outline'} title={deviceLabel(session.userAgent) || t('profile.sessionsDevice')}
                subtitle={session.current ? t('profile.sessionsCurrent') : t('profile.sessionsLastUsed', { when: formatLastSeen(session.lastUsedAt, locale) })}
                right={session.current ? <Badge label={t('common.online')} tone="green" /> : (
                  <Button title={t('profile.sessionsRevoke')} accessibilityLabel={`${t('profile.sessionsRevoke')} ${deviceLabel(session.userAgent)}`} size="sm" variant="danger" disabled={busy !== null} onPress={() => void revoke(session)} />
                )}
              />
            ))}
      </Section>
      {sessions && sessions.length > 1 ? (
        <Button
          title={t('profile.sessionsRevokeOthers')} variant="secondary" fullWidth loading={busy === 'others'}
          onPress={() => void revokeOthers()}
        />
      ) : null}
      <Sheet
        visible={form !== null} onClose={() => setForm(null)} title={title}
        footer={codes ? <Button title={t('profile.recoveryDone')} size="lg" fullWidth onPress={() => setForm(null)} />
          : <Button title={t(form === 'codes' ? 'profile.recoveryGenerate' : 'common.save')} size="lg" fullWidth loading={saving} onPress={() => void submit()} />}
      >
        {codes ? (
          <View style={{ gap: 12 }}>
            <Txt>{t('profile.recoveryNewCodesHint')}</Txt>
            <RecoveryCodeList codes={codes} />
          </View>
        ) : (
          <FormArea>
            <Txt color="muted">{t(form === 'password' ? 'settings.security.passwordHint' : form === 'email' ? 'settings.security.emailHint' : 'profile.recoveryHint')}</Txt>
            {form === 'email' ? (
              <Field label={t('profile.recoveryEmail')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" autoCorrect={false} error={errors.email} placeholder="nome@esempio.it" testID="email" />
            ) : null}
            {currentField}
            {form === 'password' ? (
              <Field
                label={t('profile.newPassword')} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="new-password" testID="new-password"
                hint={t('auth.passwordHint')} error={errors.password} returnKeyType="go" onSubmitEditing={() => void submit()}
              />
            ) : null}
            {errors.form ? <Txt variant="small" color="red" accessibilityLiveRegion="polite">{errors.form}</Txt> : null}
          </FormArea>
        )}
      </Sheet>
    </SettingsPage>
  );
}

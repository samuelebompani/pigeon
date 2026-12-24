import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { useAuth } from '../src/auth';
import { AuthLink, AuthShell } from '../src/components/AuthShell';
import { inviteNotice } from '../src/home/invite-notice';
import { useI18n } from '../src/i18n';
import { useAuthForm } from '../src/settings/useAuthForm';
import { Button, Field, Txt } from '../src/ui';

export default function LoginScreen() {
  const { login } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const { errors, busy, submit, clear } = useAuthForm();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  // The root layout moves on to the chats, or to the recovery kit, as soon as there is a session.
  const send = () => submit(username.trim() && password ? {} : { form: 'auth.missing_credentials' }, () => login(username, password));
  return (
    <AuthShell
      title={t('auth.login.title')}
      subtitle={t('auth.login.subtitle')}
      notice={inviteNotice(t)}
      footer={<AuthLink text={t('auth.login.noAccount')} link={t('auth.login.registerLink')} onPress={() => router.replace('/register' as never)} />}
    >
      <Field
        label={t('auth.username')} value={username} autoCapitalize="none" autoCorrect={false} autoComplete="username" textContentType="username" id="username"
        returnKeyType="next" error={errors.username} testID="username"
        onChangeText={(text) => {
          setUsername(text);
          clear('username');
        }}
        onSubmitEditing={() => password && void send()}
      />
      <Field
        label={t('auth.password')} value={password} secureTextEntry autoCapitalize="none" autoComplete="current-password" textContentType="password" id="password"
        returnKeyType="go" error={errors.password} testID="password"
        onChangeText={(text) => {
          setPassword(text);
          clear('password');
        }}
        onSubmitEditing={() => void send()}
      />
      {errors.form ? <Txt variant="small" color="red" accessibilityLiveRegion="polite">{errors.form}</Txt> : null}
      <Button title={t('auth.login.submit')} onPress={() => void send()} loading={busy} size="lg" fullWidth />
      <AuthLink link={t('auth.login.forgot')} onPress={() => router.push('/recover' as never)} />
    </AuthShell>
  );
}

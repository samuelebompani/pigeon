import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { useAuth } from '../src/auth';
import { AuthLink, AuthShell } from '../src/components/AuthShell';
import { useI18n } from '../src/i18n';
import { formatRecoveryCode, isValidPassword } from '../src/settings/logic';
import { useAuthForm } from '../src/settings/useAuthForm';
import { Button, Field, Segmented, Txt } from '../src/ui';

type Mode = 'email' | 'code';

export default function RecoverScreen() {
  const { recover, requestEmailRecovery, recoverWithEmail } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const { errors, busy, submit, clear, reset } = useAuthForm();
  const [mode, setMode] = useState<Mode>('email');
  const [who, setWho] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const asking = mode === 'email' && !sent;

  const send = async () => {
    const name = who.trim() ? {} : { username: 'auth.who_missing' };
    if (asking) {
      if (await submit(name, () => requestEmailRecovery(who))) setSent(true);
      return;
    }
    const complete = mode === 'email' ? code.length === 6 : code.length === 14;
    await submit(
      { ...name, ...(complete ? {} : { code: mode === 'email' ? 'auth.code_short' : 'auth.recovery_code_short' }), ...(isValidPassword(password) ? {} : { password: 'auth.password_invalid' }) },
      () => (mode === 'email' ? recoverWithEmail(who, code, password) : recover(who, code, password)),
    );
  };
  const change = (next: Mode) => {
    setMode(next);
    setCode('');
    setSent(false);
    reset();
  };
  return (
    <AuthShell
      title={t('auth.recover.title')}
      subtitle={t(asking ? 'auth.recover.emailSubtitle' : mode === 'email' ? 'auth.recover.codeSent' : 'auth.recover.subtitle')}
      pose="read"
      footer={<AuthLink link={t('auth.recover.back')} onPress={() => router.dismissTo('/login' as never)} />}
    >
      <Segmented<Mode>
        label={t('auth.recover.title')} value={mode} onChange={change}
        options={[{ value: 'email', label: t('auth.recover.viaEmail'), icon: 'mail-outline' }, { value: 'code', label: t('auth.recover.viaCode'), icon: 'key-outline' }]}
      />
      <Field
        label={t(mode === 'email' ? 'auth.recover.identifier' : 'auth.username')} value={who} autoCapitalize="none" autoCorrect={false} autoComplete="username" id="username"
        returnKeyType={asking ? 'send' : 'next'} error={errors.username} testID="who" editable={asking || mode === 'code'}
        onChangeText={(text) => {
          setWho(text);
          clear('username');
        }}
        onSubmitEditing={asking ? () => void send() : undefined}
      />
      {asking ? null : (
        <>
          <Field
            label={t(mode === 'email' ? 'auth.recover.emailCode' : 'auth.recover.code')} value={code} autoCorrect={false} error={errors.code} testID="code"
            autoCapitalize={mode === 'email' ? 'none' : 'characters'} keyboardType={mode === 'email' ? 'number-pad' : 'default'} autoComplete={mode === 'email' ? 'one-time-code' : 'off'}
            placeholder={mode === 'email' ? '123456' : t('auth.recover.codePlaceholder')} hint={mode === 'code' ? t('auth.recover.codeHint') : undefined}
            onChangeText={(text) => {
              setCode(mode === 'email' ? text.replace(/\D/g, '').slice(0, 6) : formatRecoveryCode(text));
              clear('code');
            }}
          />
          <Field
            label={t('auth.recover.newPassword')} value={password} secureTextEntry autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" id="new-password"
            hint={t('auth.passwordHint')} returnKeyType="go" error={errors.password} testID="password"
            onChangeText={(text) => {
              setPassword(text);
              clear('password');
            }}
            onSubmitEditing={() => void send()}
          />
        </>
      )}
      {errors.form ? <Txt variant="small" color="red" accessibilityLiveRegion="polite">{errors.form}</Txt> : null}
      <Button title={t(asking ? 'auth.recover.sendCode' : 'auth.recover.submit')} onPress={() => void send()} loading={busy} size="lg" fullWidth />
      {sent ? <AuthLink link={t('auth.recover.changeIdentifier')} onPress={() => change('email')} /> : null}
    </AuthShell>
  );
}

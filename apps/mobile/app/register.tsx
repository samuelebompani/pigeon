import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../src/auth';
import { DISPLAY_NAME_MAX } from '@pigeon/shared';
import { AuthLink, AuthShell } from '../src/components/AuthShell';
import { inviteNotice } from '../src/home/invite-notice';
import { useI18n } from '../src/i18n';
import { checkRegistration } from '../src/settings/logic';
import { useAuthForm } from '../src/settings/useAuthForm';
import { Button, Field, Press, Txt, useTheme } from '../src/ui';

export default function RegisterScreen() {
  const { register } = useAuth();
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const { errors, busy, submit, clear } = useAuthForm();
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [terms, setTerms] = useState(false);
  const send = () => submit(checkRegistration({ username, email, password, terms }), () => register(username, password, email, true, name));
  return (
    <AuthShell
      title={t('auth.register.title')}
      subtitle={t('auth.register.subtitle')}
      pose="hop"
      notice={inviteNotice(t)}
      footer={<AuthLink text={t('auth.register.haveAccount')} link={t('auth.register.loginLink')} onPress={() => router.replace('/login' as never)} />}
    >
      <Field
        label={t('auth.username')} value={username} autoCapitalize="none" autoCorrect={false} autoComplete="username" textContentType="username" id="username" maxLength={20}
        hint={t('auth.usernameHint')} returnKeyType="next" error={errors.username} testID="username"
        onChangeText={(text) => {
          setUsername(text);
          clear('username');
        }}
      />
      <Field
        label={t('auth.password')} value={password} secureTextEntry autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" id="new-password"
        hint={t('auth.passwordHint')} returnKeyType="next" error={errors.password} testID="password"
        onChangeText={(text) => {
          setPassword(text);
          clear('password');
        }}
      />
      <Field
        label={`${t('auth.name')} (${t('common.optional')})`} value={name} autoComplete="name" textContentType="name" id="name" maxLength={DISPLAY_NAME_MAX}
        hint={t('auth.nameHint')} returnKeyType="next" testID="name" onChangeText={setName}
      />
      <Field
        label={`${t('auth.email')} (${t('common.optional')})`} value={email} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" id="email"
        hint={t('auth.emailHint')} returnKeyType="go" error={errors.email} testID="email" onSubmitEditing={() => void send()}
        onChangeText={(text) => {
          setEmail(text);
          clear('email');
        }}
      />
      <View>
        <Press
          onPress={() => {
            setTerms((value) => !value);
            clear('terms');
          }}
          feedback="select" accessibilityRole="checkbox" accessibilityLabel={t('auth.termsAccept')} accessibilityState={{ checked: terms }} aria-checked={terms} testID="terms"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}
        >
          <Ionicons name={terms ? 'checkbox' : 'square-outline'} size={24} color={errors.terms ? colors.red : terms ? colors.primary : colors.muted} />
          <Txt variant="small" color="text" style={{ flex: 1 }}>{t('auth.termsAccept')}</Txt>
        </Press>
        {errors.terms ? <Txt variant="small" color="red" accessibilityLiveRegion="polite">{errors.terms}</Txt> : null}
        <Press onPress={() => router.push('/legal' as never)} accessibilityRole="link" accessibilityLabel={t('auth.termsRead')} style={{ minHeight: 40, justifyContent: 'center', paddingLeft: 34 }}>
          <Txt variant="label" color="primary">{t('auth.termsRead')}</Txt>
        </Press>
      </View>
      {errors.form ? <Txt variant="small" color="red" accessibilityLiveRegion="polite">{errors.form}</Txt> : null}
      <Button title={t('auth.register.submit')} onPress={() => void send()} loading={busy} size="lg" fullWidth />
    </AuthShell>
  );
}

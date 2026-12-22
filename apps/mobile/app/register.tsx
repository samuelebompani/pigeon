import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AuthShell } from '../src/components/AuthShell';
import { Button } from '../src/components/Button';
import { Field } from '../src/components/Field';
import { useAuth } from '../src/auth';
import { useErrorText, useI18n } from '../src/i18n';
import { colors, fonts } from '../src/theme';

export default function RegisterScreen() {
  const { register } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    if (loading) return;
    if (!username.trim() || !password) {
      setError(t('error.auth.missing_credentials'));
      return;
    }
    if (password !== confirm) {
      setError(t('auth.passwordsMismatch'));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await register(username, password);
      router.replace('/home' as never);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title={t('auth.register.title')}
      subtitle={t('auth.register.subtitle')}
      footer={
        <View style={styles.footerRow}>
          <Text style={styles.footerText}>{t('auth.register.haveAccount')}</Text>
          <Pressable onPress={() => router.replace('/login' as never)} accessibilityRole="link">
            <Text style={styles.link}>{t('auth.register.loginLink')}</Text>
          </Pressable>
        </View>
      }
    >
      <Field
        label={t('auth.username')}
        value={username}
        onChangeText={setUsername}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username-new"
        placeholder="username"
        hint={t('auth.usernameHint')}
      />
      <Field
        label={t('auth.password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="new-password"
        placeholder="••••••••"
        hint={t('auth.passwordHint')}
      />
      <Field
        label={t('auth.confirmPassword')}
        value={confirm}
        onChangeText={setConfirm}
        secureTextEntry
        autoCapitalize="none"
        placeholder="••••••••"
        returnKeyType="go"
        onSubmitEditing={submit}
        error={error}
      />
      <Button title={t('auth.register.submit')} onPress={submit} loading={loading} size="lg" fullWidth />
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  footerText: { fontFamily: fonts.regular, fontSize: 14, color: colors.muted },
  link: { fontFamily: fonts.semibold, fontSize: 14, color: colors.primary },
});

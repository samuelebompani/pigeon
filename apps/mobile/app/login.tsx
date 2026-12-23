import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AuthShell } from '../src/components/AuthShell';
import { Button } from '../src/components/Button';
import { Field } from '../src/components/Field';
import { useAuth } from '../src/auth';
import { useErrorText, useI18n } from '../src/i18n';
import { colors, fonts } from '../src/theme';

export default function LoginScreen() {
  const { login } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    if (loading) return;
    if (!username.trim() || !password) {
      setError(t('error.auth.missing_credentials'));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await login(username, password);
      router.replace('/home' as never);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title={t('auth.login.title')}
      subtitle={t('auth.login.subtitle')}
      footer={
        <View style={styles.footerRow}>
          <Text style={styles.footerText}>{t('auth.login.noAccount')}</Text>
          <Pressable onPress={() => router.replace('/register' as never)} accessibilityRole="link">
            <Text style={styles.link}>{t('auth.login.registerLink')}</Text>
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
        autoComplete="username"
        placeholder="username"
        returnKeyType="next"
      />
      <Field
        label={t('auth.password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="current-password"
        placeholder="••••••••"
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      <Pressable
        onPress={() => router.push('/recover' as never)}
        accessibilityRole="link"
        style={styles.forgot}
      >
        <Text style={styles.link}>{t('auth.login.forgot')}</Text>
      </Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button
        title={t('auth.login.submit')}
        onPress={submit}
        loading={loading}
        size="lg"
        fullWidth
      />
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  footerText: { fontFamily: fonts.regular, fontSize: 14, color: colors.muted },
  link: { fontFamily: fonts.semibold, fontSize: 14, color: colors.primary },
  forgot: { alignSelf: 'flex-end', marginTop: -4 },
  error: { fontFamily: fonts.medium, fontSize: 12, color: colors.red },
});

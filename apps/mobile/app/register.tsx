import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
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
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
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
    if (!acceptTerms) {
      setError(t('auth.termsRequired'));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const recoveryCodes = await register(username, password, email, true);
      router.replace((recoveryCodes.length > 0 ? '/recovery-kit' : '/home') as never);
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
        returnKeyType="next"
      />
      <Field
        label={t('auth.email')}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        autoComplete="email"
        placeholder="nome@esempio.it"
        hint={t('auth.emailHint')}
        returnKeyType="next"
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
      <Pressable
        onPress={() => setAcceptTerms((value) => !value)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: acceptTerms }}
        style={styles.termsRow}
      >
        <Ionicons
          name={acceptTerms ? 'checkbox' : 'square-outline'}
          size={20}
          color={acceptTerms ? colors.primary : colors.muted}
        />
        <Text style={styles.termsText}>{t('auth.termsAccept')}</Text>
      </Pressable>
      <Pressable
        onPress={() => router.push('/legal' as never)}
        accessibilityRole="link"
        style={styles.termsLinkRow}
      >
        <Text style={styles.termsLink}>{t('auth.termsRead')}</Text>
      </Pressable>
      <Button title={t('auth.register.submit')} onPress={submit} loading={loading} size="lg" fullWidth />
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  footerText: { fontFamily: fonts.regular, fontSize: 14, color: colors.muted },
  link: { fontFamily: fonts.semibold, fontSize: 14, color: colors.primary },
  termsRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2 },
  termsText: { flex: 1, fontFamily: fonts.regular, fontSize: 13, color: colors.text, lineHeight: 18 },
  termsLinkRow: { alignSelf: 'flex-start', marginTop: -2, marginLeft: 28 },
  termsLink: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.primary },
});

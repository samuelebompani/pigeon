import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { AuthShell } from '../src/components/AuthShell';
import { Button } from '../src/components/Button';
import { Field } from '../src/components/Field';
import { useAuth } from '../src/auth';
import { useErrorText, useI18n } from '../src/i18n';
import { colors, fonts, radius } from '../src/theme';

export default function RecoverScreen() {
  const { recover, requestEmailRecovery, recoverWithEmail } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [mode, setMode] = useState<'email' | 'code'>('email');
  const [identifier, setIdentifier] = useState('');
  const [emailSent, setEmailSent] = useState(false);
  const [emailCode, setEmailCode] = useState('');
  const [username, setUsername] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);

  const requestEmailCode = async () => {
    if (sending || loading) return;
    if (!identifier.trim()) {
      setError(t('error.auth.missing_credentials'));
      return;
    }
    setSending(true);
    setError(null);
    try {
      await requestEmailRecovery(identifier);
      setEmailSent(true);
      setEmailCode('');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSending(false);
    }
  };

  const submitEmail = async () => {
    if (loading) return;
    if (!emailCode.trim() || !password) {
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
      await recoverWithEmail(identifier, emailCode, password);
      router.replace('/home' as never);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  const submitCode = async () => {
    if (loading) return;
    if (!username.trim() || !recoveryCode.trim() || !password) {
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
      await recover(username, recoveryCode, password);
      router.replace('/home' as never);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  const switchMode = () => {
    setMode((current) => (current === 'email' ? 'code' : 'email'));
    setError(null);
    setPassword('');
    setConfirm('');
  };

  return (
    <AuthShell
      title={t('auth.recover.title')}
      subtitle={mode === 'email' ? t('auth.recover.emailSubtitle') : t('auth.recover.subtitle')}
      footer={
        <View style={styles.footerRow}>
          <Text style={styles.footerText}>{t('auth.recover.back')}</Text>
          <Pressable onPress={() => router.replace('/login' as never)} accessibilityRole="link">
            <Text style={styles.link}>{t('auth.login.submit')}</Text>
          </Pressable>
        </View>
      }
    >
      {mode === 'email' ? (
        emailSent ? (
          <>
            <View style={styles.infoBox}>
              <Ionicons name="mail-outline" size={18} color={colors.primaryDeep} />
              <Text style={styles.infoText}>{t('auth.recover.codeSent')}</Text>
            </View>
            <Field
              label={t('auth.recover.emailCode')}
              value={emailCode}
              onChangeText={(text) => setEmailCode(text.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="123456"
              returnKeyType="next"
            />
            <Field
              label={t('auth.recover.newPassword')}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="new-password"
              placeholder="••••••••"
              hint={t('auth.passwordHint')}
              returnKeyType="next"
            />
            <Field
              label={t('auth.confirmPassword')}
              value={confirm}
              onChangeText={setConfirm}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="new-password"
              placeholder="••••••••"
              returnKeyType="go"
              onSubmitEditing={submitEmail}
              error={error}
            />
            <Button
              title={t('auth.recover.submit')}
              onPress={submitEmail}
              loading={loading}
              size="lg"
              fullWidth
            />
            <Pressable
              onPress={() => {
                setEmailSent(false);
                setEmailCode('');
                setError(null);
                setPassword('');
                setConfirm('');
              }}
              accessibilityRole="link"
              style={styles.switchLink}
            >
              <Text style={styles.link}>{t('auth.recover.changeIdentifier')}</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Field
              label={t('auth.recover.identifier')}
              value={identifier}
              onChangeText={setIdentifier}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              placeholder="username"
              returnKeyType="send"
              onSubmitEditing={requestEmailCode}
            />
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <Button
              title={t('auth.recover.sendCode')}
              onPress={requestEmailCode}
              loading={sending}
              size="lg"
              fullWidth
            />
            <Pressable onPress={switchMode} accessibilityRole="link" style={styles.switchLink}>
              <Text style={styles.link}>{t('auth.recover.useEmailCode')}</Text>
            </Pressable>
          </>
        )
      ) : (
        <>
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
            label={t('auth.recover.code')}
            value={recoveryCode}
            onChangeText={setRecoveryCode}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="one-time-code"
            placeholder={t('auth.recover.codePlaceholder')}
            hint={t('auth.recover.codeHint')}
            returnKeyType="next"
          />
          <Field
            label={t('auth.recover.newPassword')}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            placeholder="••••••••"
            hint={t('auth.passwordHint')}
            returnKeyType="next"
          />
          <Field
            label={t('auth.confirmPassword')}
            value={confirm}
            onChangeText={setConfirm}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            placeholder="••••••••"
            returnKeyType="go"
            onSubmitEditing={submitCode}
            error={error}
          />
          <Button
            title={t('auth.recover.submit')}
            onPress={submitCode}
            loading={loading}
            size="lg"
            fullWidth
          />
          <Pressable onPress={switchMode} accessibilityRole="link" style={styles.switchLink}>
            <Text style={styles.link}>{t('auth.recover.useEmail')}</Text>
          </Pressable>
        </>
      )}
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  footerText: { fontFamily: fonts.regular, fontSize: 14, color: colors.muted },
  link: { fontFamily: fonts.semibold, fontSize: 14, color: colors.primary },
  error: { fontFamily: fonts.medium, fontSize: 12, color: colors.red },
  switchLink: { alignSelf: 'center' },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 11,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: '#d3e0ea',
  },
  infoText: { flex: 1, fontFamily: fonts.regular, fontSize: 12.5, color: colors.primaryDeep, lineHeight: 18 },
});

import React from 'react';
import { Image, Platform, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '../i18n';
import { KeyboardScrollView, makeStyles, Press, Screen, Txt } from '../ui';
import { Pip } from './Pip';
import type { PipAnimation } from './pip-types';

export function LangToggle() {
  const { locale, setLocale, t } = useI18n();
  const styles = useStyles();
  return (
    <View style={styles.langWrap} accessibilityRole="radiogroup" accessibilityLabel={t('profile.language')}>
      {(['it', 'en'] as const).map((code) => {
        const active = locale === code;
        return (
          <Press
            key={code}
            onPress={() => setLocale(code)}
            feedback="select"
            accessibilityRole="radio"
            accessibilityLabel={code === 'it' ? 'Italiano' : 'English'}
            accessibilityState={{ checked: active }}
            aria-checked={active}
            hitSlop={6}
            style={[styles.langBtn, active ? styles.langBtnActive : null]}
          >
            <Txt variant="label" color={active ? 'onPink' : 'muted'}>{code.toUpperCase()}</Txt>
          </Press>
        );
      })}
    </View>
  );
}

/** Groups the fields of one form. In browsers it is a real <form>, which is what password managers look for. */
export function FormArea({ children }: { children: React.ReactNode }) {
  if (Platform.OS !== 'web') return <View style={{ gap: 14 }}>{children}</View>;
  return React.createElement('form', {
    onSubmit: (event: { preventDefault(): void }) => event.preventDefault(),
    noValidate: true,
    style: { display: 'flex', flexDirection: 'column', gap: 14, margin: 0 },
  }, children);
}

/** A line of text with a link at the end, under the forms. */
export function AuthLink({ text, link, onPress }: { text?: string; link: string; onPress: () => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: 6 }}>
      {text ? <Txt color="muted">{text}</Txt> : null}
      <Press onPress={onPress} accessibilityRole="link" accessibilityLabel={link} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Txt variant="label" color="primary" style={{ fontSize: 15 }}>{link}</Txt>
      </Press>
    </View>
  );
}

/** Shared layout for login, register and recover: brand, pigeon, form. One animation only: these pages open first. */
export function AuthShell({ title, subtitle, children, footer, pose = 'happy', notice }: {
  title: string; subtitle: string; children: React.ReactNode; footer?: React.ReactNode; pose?: PipAnimation; notice?: string | null;
}) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { width, height } = useWindowDimensions();
  const wide = width >= 900;
  const pip = wide ? 260 : height < 700 ? 84 : 112;
  const top = (
    <View style={styles.topRow}>
      <Image source={require('../../assets/icon.png')} style={styles.brandMark} accessibilityIgnoresInvertColors />
      <View style={{ flex: 1 }}>
        <Txt variant="title">{t('app.name')}</Txt>
        <Txt variant="caption" color="muted">{t('brand.tag')}</Txt>
      </View>
      <LangToggle />
    </View>
  );
  const hero = (
    <View style={[styles.hero, wide ? { flex: 1 } : null]}>
      <Pip animation={pose} size={pip} />
      <Txt variant="hero" center style={wide ? { fontSize: 38, lineHeight: 46 } : null}>{title}</Txt>
      <Txt color="muted" center style={{ maxWidth: 360 }}>{subtitle}</Txt>
      {wide ? (
        <View style={styles.badges}>
          {(['chat', 'pigeon', 'free'] as const).map((key) => (
            <View key={key} style={styles.badge}><Txt variant="label" color="pinkDeep">{t(`auth.badge.${key}`)}</Txt></View>
          ))}
        </View>
      ) : null}
    </View>
  );
  return (
    // The column is set on the content: a scrolling area as narrow as the card would cut its shadow.
    <Screen maxWidth={Infinity} tone="clear" edges={['left', 'right']}>
      <KeyboardScrollView
        keyboardInputOffset={72}
        offset={0}
        contentContainerStyle={[styles.scroll, { width: '100%', maxWidth: wide ? 1040 : 480, alignSelf: 'center' }, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 20 }]}
      >
        {top}
        <View style={wide ? styles.columns : { gap: 16 }}>
          {hero}
          <View style={wide ? { width: 430, gap: 12 } : { gap: 8 }}>
            {notice ? <View style={styles.notice}><Txt variant="label" color="pinkDeep" center>{notice}</Txt></View> : null}
            <View style={styles.card}><FormArea>{children}</FormArea></View>
            {footer}
          </View>
        </View>
      </KeyboardScrollView>
    </Screen>
  );
}

const useStyles = makeStyles(({ colors, radius, shadow }) => ({
  scroll: { paddingHorizontal: 20, gap: 14, flexGrow: 1 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: { width: 44, height: 44, borderRadius: 14 },
  langWrap: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.full, padding: 3, gap: 2, ...shadow.sm },
  langBtn: { paddingHorizontal: 12, borderRadius: radius.full, minHeight: 34, justifyContent: 'center' },
  langBtnActive: { backgroundColor: colors.pink },
  columns: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 48 },
  hero: { alignItems: 'center', gap: 4 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 16 },
  badge: { backgroundColor: colors.pinkSoft, borderRadius: radius.full, paddingHorizontal: 14, paddingVertical: 7 },
  notice: { backgroundColor: colors.pinkSoft, borderRadius: radius.md, padding: 12 },
  card: { backgroundColor: colors.surface, borderRadius: radius.xl, padding: 20, ...shadow.lg },
}));

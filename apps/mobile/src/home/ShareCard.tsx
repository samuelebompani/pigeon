import React from 'react';
import { Platform, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { useI18n } from '../i18n';
import { lightColors } from '../palette';
import { copyText, shareInvite } from '../share';
import { Button, makeStyles, Txt, useToast } from '../ui';
import { useAction } from './useAction';

/** A link as a QR code, with share and copy. Always dark on white: cameras cannot read it the other way round. */
export function ShareCard({ link, title, body, message, size = 188, children }: {
  link: string; title?: string; body?: string; message: string; size?: number; children?: React.ReactNode;
}) {
  const { t } = useI18n();
  const styles = useStyles();
  const { showToast } = useToast();
  const { run } = useAction();
  const share = () => run('share', async () => {
    if (await shareInvite(message, title ?? t('app.name')) === 'copied') showToast(t('home.share.copied'), { tone: 'success' });
  });
  return (
    <View style={styles.card}>
      <View accessible accessibilityRole="image" accessibilityLabel={t('home.share.qr')} style={styles.paper}>
        <QRCode
          value={link} size={size} color={lightColors.textStrong} backgroundColor="#FFFFFF" ecl="Q"
          logo={require('../../assets/icon.png')} logoSize={size * 0.2} logoMargin={3} logoBorderRadius={8} logoBackgroundColor="#FFFFFF"
        />
      </View>
      {title ? <Txt variant="title" center>{title}</Txt> : null}
      {body ? <Txt variant="small" center style={{ maxWidth: 320 }}>{body}</Txt> : null}
      <Txt variant="small" color="primary" center selectable numberOfLines={2}>{link.replace(/^https?:\/\//, '')}</Txt>
      <View style={styles.buttons}>
        <Button title={t('home.share.share')} icon={Platform.OS === 'ios' ? 'share-outline' : 'share-social-outline'} style={{ flexGrow: 1 }} onPress={() => void share()} />
        <Button title={t('home.share.copy')} icon="copy-outline" variant="soft" style={{ flexGrow: 1 }} onPress={() => void run('copy', () => copyText(link), t('home.share.copied'))} />
      </View>
      {children}
    </View>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  card: { alignItems: 'center', gap: 8, padding: 18, borderRadius: radius.xl, backgroundColor: colors.pinkSoft },
  paper: { padding: 14, borderRadius: radius.lg, backgroundColor: '#FFFFFF', marginBottom: 6 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignSelf: 'stretch', maxWidth: 360, width: '100%', marginHorizontal: 'auto', marginTop: 6 },
}));

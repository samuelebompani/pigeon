import React, { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg from 'react-native-svg';
import type { PigeonStyle, PostcardDesign } from '@pigeon/shared';
import { ART, C, P } from '../art/kit';
import { useI18n } from '../i18n';
import { fonts } from '../theme';
import { PostcardPicture } from './PostcardPicture';
import { postmarkDate } from './flight';

/** The paper is a drawing, so it keeps its colours in the dark theme. */
export const PAPER = { bg: '#FFF7EC', line: '#EBDCC6', ink: '#3F4760', soft: '#6B6478', edge: '#E8D9C2' } as const;

export type PostcardFaceProps = {
  design: PostcardDesign;
  /** What is written on it. Empty or null: nothing to read yet, so the card shows `sealed` instead. */
  content?: string | null;
  /** Who signs it. */
  from?: string | null;
  /** Postmark date. */
  date?: string | number | null;
  width: number;
  /** Shown on the lines while the text is not readable, for example "Si legge quando atterra". */
  sealed?: string;
  /** Only the picture side, for pickers. */
  pictureOnly?: boolean;
  /** The sender's pigeon stands in the picture. */
  pigeon?: Partial<PigeonStyle> | null;
  /** Longest text shown, in lines. Without it the card grows. */
  maxLines?: number;
};

/** A postcard: picture on top, writing, stamp and postmark below. Used by the composer and by the chat bubble. */
export const PostcardFace = memo(function PostcardFace({
  design, content, from, date, width, sealed, pictureOnly = false, maxLines, pigeon = null,
}: PostcardFaceProps) {
  const { t } = useI18n();
  const picture = Math.round(width * 0.56);
  const text = content?.trim() ?? '';
  const mark = postmarkDate(date);
  const label = t(`postcard.design.${design}`);
  return (
    <View style={[styles.card, { width }]} accessible accessibilityLabel={[t('postcard.label', { design: label }), text || sealed, from].filter(Boolean).join('. ')}>
      <View style={{ height: picture, borderRadius: 10, overflow: 'hidden' }}>
        <PostcardPicture design={design} width={width - 12} height={picture} pigeon={pigeon} />
      </View>
      {pictureOnly ? null : (
        <View style={styles.back}>
          <View style={styles.writing}>
            {text ? (
              <Text style={styles.text} numberOfLines={maxLines} maxFontSizeMultiplier={1.4}>{text}</Text>
            ) : (
              <>
                {[92, 100, 70].map((share) => <View key={share} style={[styles.scribble, { width: `${share}%` }]} />)}
                {sealed ? <Text style={styles.sealed} maxFontSizeMultiplier={1.4}>{sealed}</Text> : null}
              </>
            )}
            {from ? <Text style={styles.from} numberOfLines={1} maxFontSizeMultiplier={1.4}>{`— ${from}`}</Text> : null}
          </View>
          <View style={styles.stampBox}>
            <Stamp design={design} />
            {mark ? <Postmark date={mark} /> : null}
          </View>
        </View>
      )}
    </View>
  );
});

function Stamp({ design }: { design: PostcardDesign }) {
  return (
    <View style={styles.stamp}>
      <View style={styles.stampPicture}><PostcardPicture design={design} width={44} height={36} /></View>
      <Text style={styles.stampText} allowFontScaling={false}>COO</Text>
    </View>
  );
}

function Postmark({ date }: { date: string }) {
  return (
    <View style={styles.postmark}>
      <Svg width={58} height={44} viewBox="0 0 58 44" style={StyleSheet.absoluteFill}>
        <C x={20} y={22} r={18} s={ART.ink} w={1.6} />
        <C x={20} y={22} r={13.5} s={ART.ink} w={1} />
        <P d="M38 14C43 11 47 17 52 14M38 20C43 17 47 23 52 20M38 26C43 23 47 29 52 26M38 32C43 29 47 35 52 32" s={ART.ink} w={1.4} />
      </Svg>
      <Text style={styles.postmarkText} allowFontScaling={false}>{date}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: PAPER.bg, borderRadius: 14, padding: 6, borderWidth: 1, borderColor: PAPER.edge },
  back: { flexDirection: 'row', gap: 10, paddingHorizontal: 8, paddingTop: 10, paddingBottom: 6, minHeight: 92 },
  writing: { flex: 1, minWidth: 0, gap: 6 },
  text: { fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 21, color: PAPER.ink },
  from: { fontFamily: fonts.displayBold, fontSize: 13, color: PAPER.soft, marginTop: 'auto' },
  scribble: { height: 7, borderRadius: 4, backgroundColor: PAPER.line, marginTop: 5 },
  sealed: { fontFamily: fonts.regular, fontStyle: 'italic', fontSize: 12.5, lineHeight: 17, color: PAPER.soft, marginTop: 4 },
  stampBox: { width: 62, alignItems: 'flex-end', borderLeftWidth: 1, borderLeftColor: PAPER.line },
  stamp: { padding: 3, backgroundColor: '#FFFFFF', borderWidth: 1.2, borderStyle: 'dashed', borderColor: '#B9AFC0', borderRadius: 3, alignItems: 'center' },
  stampPicture: { width: 44, height: 36, borderRadius: 2, overflow: 'hidden' },
  stampText: { fontFamily: fonts.bold, fontSize: 7, letterSpacing: 1.5, color: PAPER.soft, marginTop: 1 },
  postmark: { position: 'absolute', left: -14, top: 28, width: 58, height: 44, opacity: 0.55, transform: [{ rotate: '-12deg' }] },
  postmarkText: { position: 'absolute', left: 0, width: 40, top: 17, textAlign: 'center', fontFamily: fonts.bold, fontSize: 7, color: ART.ink },
});

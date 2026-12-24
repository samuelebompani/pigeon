// Contact sheet of all the Pigeon 2 artwork. See render-preview.mjs.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ScrollView, Text, View } from 'react-native';
import { PIGEON_COLORS, PIGEON_EYE_COLORS, PIGEON_FOODS, pigeonAccessoryZones, POSTCARD_DESIGNS, SOUVENIRS } from '@pigeon/shared';
import {
  CarryItem, ChatWallpaper, DeliveryGlyph, EMPTY_KINDS, EmptyArt, GROUP_AVATARS, GroupAvatarArt, NestScenery, PIGEON_ICONS, PigeonIcon, PostcardArt, SCENERIES, SouvenirArt,
} from '../../apps/mobile/src/art';
import { PipPoster, type PipPose } from '../../apps/mobile/src/components/PipPoster';

const dark = new URLSearchParams(location.search).get('scheme') === 'dark';
const INK = dark ? '#CBD7E2' : '#334155';
const POSES: PipPose[] = ['front', 'idle', 'walk', 'peck', 'coo', 'fly', 'turn', 'hop', 'sleep', 'happy', 'dance', 'read', 'sad', 'skate', 'eat'];
const ZONES = Object.values(pigeonAccessoryZones());
const ACCESSORIES = ZONES.flat();
/** Something in every zone at once. */
const fullOutfit = (j: number) => ZONES.map((zone, z) => zone[(j + z) % zone.length]);

function Section({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <View testID={`section-${name}`} style={{ padding: 14, backgroundColor: dark ? '#0C1720' : '#F2F5F9' }}>
      <Text style={{ color: INK, fontSize: 18, fontWeight: '700', marginBottom: 8 }}>{name}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{children}</View>
    </View>
  );
}
function Cell({ label, children }: { label: string; children: React.ReactNode }) {
  return <View style={{ alignItems: 'center' }}>{children}<Text style={{ color: INK, fontSize: 10 }}>{label}</Text></View>;
}

function Preview() {
  return (
    <ScrollView>
      <Section name="poses">{POSES.map((p) => <Cell key={p} label={p}><PipPoster pose={p} size={230} /></Cell>)}</Section>
      <Section name="front">{ACCESSORIES.map((a) => <Cell key={a} label={a}><PipPoster pose="front" size={168} style={{ accessories: [a] }} /></Cell>)}</Section>
      {ZONES.map((zone, z) => (
        <Section key={z} name={`front-large-${Object.keys(pigeonAccessoryZones())[z]}`}>{zone.map((a) => <Cell key={a} label={a}><PipPoster pose="front" size={410} style={{ accessories: [a] }} /></Cell>)}</Section>
      ))}
      <Section name="front-outfits">
        {PIGEON_COLORS.map((c, j) => <Cell key={c} label={`${c}: ${fullOutfit(j).join(', ')}`}><PipPoster pose="front" size={410} style={{ color: c, accessories: fullOutfit(j) }} /></Cell>)}
      </Section>
      <Section name="front-small">
        {[64, 40].flatMap((size) => ACCESSORIES.map((a) => <PipPoster key={`${a}${size}`} pose="front" size={size} style={{ accessories: [a] }} />))}
        {PIGEON_COLORS.map((c, j) => <PipPoster key={c} pose="front" size={64} style={{ color: c, accessories: fullOutfit(j) }} />)}
        {(['baby', 'young', 'adult', 'elder'] as const).map((s) => <Cell key={s} label={s}><PipPoster pose="front" size={230} stage={s} /><PipPoster pose="front" size={230} stage={s} style={{ accessories: ['crown', 'glasses'] }} /></Cell>)}
      </Section>
      <Section name="outfits">{POSES.map((p, j) => <Cell key={p} label={p}><PipPoster pose={p} size={200} style={{ color: PIGEON_COLORS[j % 9], accessories: [ZONES[j % 5][j % ZONES[j % 5].length], ZONES[(j + 2) % 5][(j * 2 + 1) % ZONES[(j + 2) % 5].length]] }} /></Cell>)}</Section>
      <Section name="colours">
        {PIGEON_COLORS.map((c, j) => <Cell key={c} label={`${c}, ${PIGEON_EYE_COLORS[j]}`}><PipPoster size={126} style={{ color: c, eyes: PIGEON_EYE_COLORS[j] }} /><PipPoster pose="front" size={126} style={{ color: c, eyes: PIGEON_EYE_COLORS[j] }} /></Cell>)}
        {(['baby', 'young', 'adult', 'elder'] as const).map((s) => <Cell key={s} label={s}><PipPoster size={150} stage={s} /><PipPoster pose="front" size={150} stage={s} /></Cell>)}
        {PIGEON_COLORS.map((c) => <Cell key={c} label="bust"><PipPoster size={56} crop="bust" pose="front" style={{ color: c }} /><PipPoster size={56} crop="bust" style={{ color: c }} /></Cell>)}
        {PIGEON_FOODS.map((f) => <Cell key={f} label={f}><PipPoster size={110} pose="eat" style={{ food: f }} /></Cell>)}
      </Section>
      <Section name="sceneries">{SCENERIES.flatMap((n) => [false, true].map((night) => (
        <Cell key={`${n}${night}`} label={`${n}, ${night ? 'night' : 'day'}`}><NestScenery scenery={n} night={night} width={300} height={225}><View style={{ position: 'absolute', left: 100, bottom: 2 }}><PipPoster size={100} /></View></NestScenery></Cell>
      )))}</Section>
      <Section name="postcards">{POSTCARD_DESIGNS.map((d, j) => <Cell key={d} label={d}><PostcardArt design={d} width={400} height={225} pigeon={{ color: PIGEON_COLORS[j], accessories: j === 1 ? ['sunglasses'] : [] }} /></Cell>)}
        <Cell label="cropped, no pigeon"><PostcardArt design="piazza" width={160} height={160} /></Cell></Section>
      <Section name="empty">{EMPTY_KINDS.map((k) => <Cell key={k} label={k}><EmptyArt kind={k} size={400} /></Cell>)}</Section>
      <Section name="souvenirs">{SOUVENIRS.map((k) => <Cell key={k} label={k}><SouvenirArt kind={k} size={150} /><View style={{ flexDirection: 'row' }}><SouvenirArt kind={k} size={40} /><SouvenirArt kind={k} size={40} locked /></View></Cell>)}</Section>
      <Section name="group-avatars">{GROUP_AVATARS.map((k) => <Cell key={k} label={k}><GroupAvatarArt id={k} size={140} /><GroupAvatarArt id={k} size={40} /></Cell>)}</Section>
      <Section name="icons">
        {PIGEON_ICONS.map((n) => <Cell key={n} label={n}><PigeonIcon name={n} size={96} color={INK} accent={dark ? '#5A3040' : undefined} /><PigeonIcon name={n} size={24} color={INK} accent={dark ? '#5A3040' : undefined} /></Cell>)}
        {(['sending', 'sent', 'delivered', 'read', 'failed'] as const).map((d) => <Cell key={d} label={d}><DeliveryGlyph state={d} size={64} color={dark ? '#93A6B8' : undefined} readColor={dark ? '#35C9B3' : undefined} /><View style={{ height: 24, justifyContent: 'center' }}><DeliveryGlyph state={d} size={14} color={dark ? '#93A6B8' : undefined} readColor={dark ? '#35C9B3' : undefined} /></View></Cell>)}
        {(['letter', 'postcard', 'crumb'] as const).map((k) => <Cell key={k} label={k}><CarryItem kind={k} size={96} /><CarryItem kind={k} size={26} /></Cell>)}
      </Section>
      <Section name="wallpaper"><View style={{ width: 800, height: 560 }}><ChatWallpaper dark={dark} /></View></Section>
    </ScrollView>
  );
}
createRoot(document.getElementById('root')!).render(<Preview />);

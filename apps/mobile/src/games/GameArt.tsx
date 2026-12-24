import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { GameId, PigeonLifeStage, PigeonStyle } from '@pigeon/shared';
import { NestScenery } from '../art/sceneries';
import { PipPoster } from '../components/PipPoster';
import { CityFar, CitySky, CityStreet, CITY_TILE, FallingArt, GateArt } from './art';

/** The poster of a game, with the chat's own pigeon in it. */
export const GamePoster = memo(function GamePoster({ game, width, height, style, stage, night = false }: {
  game: GameId; width: number; height: number; style: PigeonStyle; stage: PigeonLifeStage; night?: boolean;
}) {
  if (game === 'crumbs') {
    const size = height * 0.72;
    const falling = [['croissant', 0.12, 0.3, 15], ['gold', 0.3, 0.1, -10], ['bread', 0.74, 0.12, 12], ['crumb', 0.9, 0.42, 0], ['sock', 0.56, 0.04, 20]] as const;
    return (
      <NestScenery scenery="piazza" night={night} width={width} height={height}>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: night ? 'rgba(18, 20, 52, 0.25)' : 'rgba(255, 255, 255, 0.25)' }]} />
        {falling.map(([kind, x, y, turn]) => (
          <View key={kind} style={{ position: 'absolute', left: width * x - 20, top: height * y, transform: [{ rotate: `${turn}deg` }] }}><FallingArt kind={kind} size={height * 0.25} /></View>
        ))}
        <View style={{ position: 'absolute', left: width * 0.5 - size / 2, bottom: 2 }}><PipPoster pose="idle" style={style} stage={stage} size={size} /></View>
      </NestScenery>
    );
  }
  const scale = height / 300;
  return (
    <View style={{ width, height, overflow: 'hidden' }}>
      <CitySky width={width} height={height} night={night} />
      <View style={{ position: 'absolute', left: -60, bottom: 10, flexDirection: 'row' }}>
        {Array.from({ length: Math.ceil((width + 60) / (CITY_TILE * scale)) }, (_, i) => <CityFar key={i} height={340} scale={scale} night={night} />)}
      </View>
      {[width * 0.52, width * 0.52 + 190 * scale].map((x, i) => (
        <View key={x} style={{ position: 'absolute', left: x, top: 0, width: 92, height: 286, transform: [{ scale }], transformOrigin: 'top left' }}>
          <GateArt look={i * 7 + 2} width={64} top={i ? 86 : 60} bottom={i ? 214 : 190} height={286} night={night} />
        </View>
      ))}
      <View style={{ position: 'absolute', left: 0, bottom: 0, flexDirection: 'row' }}>
        {Array.from({ length: Math.ceil(width / (CITY_TILE * scale)) + 1 }, (_, i) => <CityStreet key={i} height={30} scale={scale} night={night} />)}
      </View>
      <View style={{ position: 'absolute', left: width * 0.26 - height * 0.3, top: height * 0.13, transform: [{ rotate: '-10deg' }] }}>
        <PipPoster pose="fly" flip style={style} stage={stage} size={height * 0.68} />
      </View>
    </View>
  );
});

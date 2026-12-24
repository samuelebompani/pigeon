import React, { memo } from 'react';
import { isScenery, NestScenery } from '../art/sceneries';

/** A small picture of a scenery. The night city is at its best at night. */
export const SceneryThumb = memo(function SceneryThumb({ scenery, width, height }: { scenery: string; width: number; height: number }) {
  return <NestScenery scenery={isScenery(scenery) ? scenery : 'rooftop'} night={scenery === 'night_city'} width={width} height={height} style={{ borderRadius: 10 }} />;
});

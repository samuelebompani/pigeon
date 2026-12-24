import React from 'react';
import { isScenery, SceneryLayerView } from '../art/sceneries';

/** The place behind the pigeon, without its sky. `layer` far moves less than near. */
export function Backdrop({ scenery, layer, width, height, night }: {
  scenery: string; layer: 'far' | 'near'; width: number; height: number; night: boolean;
}) {
  return (
    <SceneryLayerView scenery={isScenery(scenery) ? scenery : 'rooftop'} layer={layer === 'far' ? 'back' : 'front'} night={night} width={width} height={height} />
  );
}

import { ProjectState } from '../types';
import { generateScrews } from './framing/screwGenerator';
import { generateFloorJoists } from './framing/floorGenerator';
import { generateWalls } from './framing/wallGenerator';
import { generateRoof } from './framing/roofGenerator';

export type FramingGroup = 'foundation' | 'floor' | 'wall' | 'roof';

export interface FramingMember {
  id: string;
  group: FramingGroup;
  type: 'stud' | 'plate' | 'joist' | 'rafter' | 'header' | 'sill' | 'ridge' | 'screw';
  position: [number, number, number]; // Center in world coordinates [X, Y, Z]
  rotation: [number, number, number]; // Rotation angles [X, Y, Z] in radians
  size: [number, number, number];     // Size dimensions [width, height, depth]
  profilePoints?: [number, number][]; // Optional local XY mitered polygon extruded along Z by size[2]
  level?: number;                     // Explicit floor level (0..N-1 for floors/walls, N for roof floor, 0 for screws)
  floorId?: string;                   // Explicit association to specific Floor (or 'floor-roof')
  wallId?: string;                    // Explicit association to specific Wall
}

export const getWallLayers = (state: ProjectState) => {
  return state.wallLayers ?? { outer: 0.02, middle: 0.10, inner: 0.03 };
};

export function generateFraming(state: ProjectState): FramingMember[] {
  return [
    ...generateScrews(state),
    ...generateFloorJoists(state),
    ...generateWalls(state),
    ...generateRoof(state),
  ];
}

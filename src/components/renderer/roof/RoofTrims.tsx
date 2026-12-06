import { useMemo } from 'react';
import { Shape } from 'three';
import { RoofCoversConfig } from '../../../types';
import { RAFTER_HEIGHT, RoofFasciaPlacement } from '../../../utils/framing/roofGenerator';
import { createSlopeShape } from './roofHelpers';

interface RoofSoffitProps {
  lengthZ: number;
  lengthX: number;
  roofCovers: Required<RoofCoversConfig>;
}

/** Renders soffit ceiling boards under the overhang. */
export function RoofSoffit({ lengthZ, lengthX, roofCovers }: RoofSoffitProps) {
  if (roofCovers.soffitMaterial === 'none') return null;
  const boardW = roofCovers.soffitWidth || 0.12;
  const boardT = roofCovers.soffitThickness || 0.015;
  const color = '#8b5a2b';

  const numBoards = Math.ceil(lengthX / boardW);
  const boards: React.ReactNode[] = [];

  for (let i = 0; i < numBoards; i++) {
    const bx = i * boardW;
    const w = Math.min(boardW, lengthX - bx) - 0.002;
    if (w <= 0.01) continue;

    boards.push(
      <mesh key={`soffit-${i}`} position={[bx + w / 2, -0.0015 - boardT / 2, 0]}>
        <boxGeometry args={[w, boardT, lengthZ]} />
        <meshStandardMaterial color={color} roughness={0.7} />
      </mesh>
    );
  }
  return <group>{boards}</group>;
}

interface RoofGableTrimProps {
  slopeLength: number;
  zPos: number;
  angleRad: number;
  roofCovers: Required<RoofCoversConfig>;
  isFlat?: boolean;
}

/** Renders sloped gable wind boards seated cleanly beneath roof sheathing with plumb-cut ends. */
export function RoofGableTrim({ slopeLength, zPos, angleRad, roofCovers, isFlat = false }: RoofGableTrimProps) {
  const boardH = roofCovers.gableHeight || 0.18;
  const boardT = roofCovers.gableThickness || 0.02;
  // Tiny ridge-side inset on saddle roofs prevents left/right gable boards from Z-fighting at X=0
  const ridgeInset = isFlat ? 0 : 0.0015;

  const extrudeArgs = useMemo<[Shape, { depth: number; bevelEnabled: false }]>(
    () => [createSlopeShape(Math.max(0.05, slopeLength - ridgeInset), boardH, angleRad), { depth: boardT, bevelEnabled: false }],
    [slopeLength, ridgeInset, boardH, angleRad, boardT]
  );

  if (roofCovers.gableMaterial === 'none') return null;

  const yOffset = RAFTER_HEIGHT - boardH;
  // Compensate horizontal plumb shift when offsetting along local Y so both ends stay strictly plumb with fascia/ridge
  const xOffset = -yOffset * Math.tan(angleRad) + ridgeInset;

  return (
    <mesh position={[xOffset, yOffset, zPos - boardT / 2]} rotation={[0, 0, 0]}>
      <extrudeGeometry args={extrudeArgs} />
      <meshStandardMaterial color="#5c3a21" roughness={0.7} />
    </mesh>
  );
}

interface RoofFasciaBoardsProps {
  fasciaBoards: RoofFasciaPlacement[];
}

/** Renders eaves fascia boards directly from shared envelope placements. */
export function RoofFasciaBoards({ fasciaBoards }: RoofFasciaBoardsProps) {
  if (fasciaBoards.length === 0) return null;
  return (
    <>
      {fasciaBoards.map((board) => (
        <mesh key={board.key} position={board.position} rotation={[0, 0, 0]}>
          <boxGeometry args={board.size} />
          <meshStandardMaterial color="#5c3a21" roughness={0.7} />
        </mesh>
      ))}
    </>
  );
}

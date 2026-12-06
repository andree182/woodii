import { useMemo } from 'react';
import { Shape } from 'three';
import { RoofCoversConfig, UIState } from '../../../types';
import { RoofEnvelopeMetrics, SHINGLE_THICKNESS } from '../../../utils/framing/roofGenerator';
import { computeOverlappedSegments, createSlopeShape, getMetalVisual } from './roofHelpers';

interface RoofGableFlashingProps {
  envelope: RoofEnvelopeMetrics;
  angleRad: number;
  roofCovers: Required<RoofCoversConfig>;
  mode: UIState['seeThroughMode'];
  isFlat?: boolean;
}

/** Renders sloped gable/rake 90°-rotated "T" water-stop flashing with visible overlap joints along both Z ends of a slope. */
export function RoofGableFlashing({
  envelope,
  angleRad,
  roofCovers,
  mode,
  isFlat = false,
}: RoofGableFlashingProps) {
  const enabled = roofCovers.flashingMaterial !== 'none' && (mode === 'sheathing' || mode === 'solid');
  const flashingT = 0.004;
  const widthVal = Math.max(0.05, roofCovers.flashingWidth);
  const deckLeg = Math.min(0.11, Math.max(0.045, widthVal * 0.55));
  const dropLeg = Math.min(0.11, Math.max(0.045, widthVal * 0.55));
  // Raised water-stop lip above the roof deck (completes the 90°-rotated "T" profile so water stays on the roof)
  const upstandH = Math.min(0.05, Math.max(0.025, widthVal * 0.28));
  const totalBarH = dropLeg + upstandH;
  const ridgeInset = isFlat ? 0 : 0.002;
  const runLen = Math.max(0.05, envelope.slopeLength - ridgeInset);
  const shingleTopH = envelope.shingleBaseHeight + SHINGLE_THICKNESS + 0.003;

  const segmentsWithGeometry = useMemo(() => {
    if (!enabled) return [];
    const extrudeOpts: { depth: number; bevelEnabled: false } = { depth: flashingT, bevelEnabled: false };
    return computeOverlappedSegments(runLen, roofCovers.flashingPieceLength, roofCovers.flashingOverlap)
      .filter((seg) => seg.end - seg.start > 0.01)
      .map((seg) => {
        const segLen = seg.end - seg.start;
        return {
          ...seg,
          segLen,
          apronArgs: [createSlopeShape(segLen, totalBarH, angleRad), extrudeOpts] as [
            Shape,
            { depth: number; bevelEnabled: false }
          ],
        };
      });
  }, [enabled, runLen, roofCovers.flashingPieceLength, roofCovers.flashingOverlap, totalBarH, angleRad]);

  if (!enabled || segmentsWithGeometry.length === 0) return null;

  const metal = getMetalVisual(roofCovers.flashingMaterial);
  const sides: (-1 | 1)[] = [-1, 1];

  return (
    <group>
      {sides.map((signZ) =>
        segmentsWithGeometry.map((seg) => {
          const step = (seg.index % 2) * 0.0014;
          const yTop = shingleTopH + step;
          const xDeckCenter = ridgeInset + seg.start + seg.segLen / 2 - yTop * Math.tan(angleRad);
          const zOuterFace = signZ * (envelope.roofDepth / 2 + 0.004 + step);
          const zDeckCenter = signZ * (envelope.roofDepth / 2 + 0.004 + step + flashingT - deckLeg / 2);

          const yApron = yTop + flashingT - dropLeg;
          const xApron = ridgeInset + seg.start - yApron * Math.tan(angleRad);
          const zApronMin = signZ > 0 ? zOuterFace : zOuterFace - flashingT;

          return (
            <group key={`gable-flash-${signZ}-${seg.index}`}>
              {/* Inward deck stem of the 90°-rotated "T" resting along the roof edge */}
              <mesh position={[xDeckCenter, yTop + flashingT / 2, zDeckCenter]} castShadow receiveShadow>
                <boxGeometry args={[seg.segLen, flashingT, deckLeg]} />
                <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
              </mesh>
              {/* Plumb-cut outer vertical bar: downward apron + raised water-stop upstand lip */}
              <mesh position={[xApron, yApron, zApronMin]} castShadow receiveShadow>
                <extrudeGeometry args={seg.apronArgs} />
                <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
              </mesh>
            </group>
          );
        })
      )}
    </group>
  );
}

interface RoofEaveFlashingProps {
  keyPrefix: string;
  signX: -1 | 1;
  envelope: RoofEnvelopeMetrics;
  yTopEave: number;
  angleRad: number;
  roofCovers: Required<RoofCoversConfig>;
  mode: UIState['seeThroughMode'];
  slopeDownTowardSignX: boolean;
}

/** Renders horizontal eave "L" drip-edge (over gutters) or flat-roof high-edge 90°-rotated "T" water-stop flashing. */
export function RoofEaveFlashing({
  keyPrefix,
  signX,
  envelope,
  yTopEave,
  angleRad,
  roofCovers,
  mode,
  slopeDownTowardSignX,
}: RoofEaveFlashingProps) {
  if (roofCovers.flashingMaterial === 'none') return null;
  if (mode !== 'sheathing' && mode !== 'solid') return null;

  const metal = getMetalVisual(roofCovers.flashingMaterial);
  const flashingT = 0.004;
  const widthVal = Math.max(0.05, roofCovers.flashingWidth);
  const deckLeg = Math.min(0.11, Math.max(0.045, widthVal * 0.55));
  const dropLeg = Math.min(0.11, Math.max(0.045, widthVal * 0.55));
  // Raised water-stop lip only on the high/top side of flat roofs (90°-rotated "T"); eaves over gutters stay "L"
  const upstandH = Math.min(0.05, Math.max(0.025, widthVal * 0.28));
  const upstandVert = slopeDownTowardSignX ? 0 : (flashingT + upstandH) / Math.cos(angleRad);
  const verticalBarH = dropLeg + upstandVert;
  const verticalBarCenterY = (upstandVert - dropLeg) / 2;

  const runLen = envelope.roofDepth + 0.012;
  const segments = computeOverlappedSegments(runLen, roofCovers.flashingPieceLength, roofCovers.flashingOverlap);
  const baseOuterX = signX * (envelope.outerEaveX + 0.003);
  const topEdgeY = yTopEave + (SHINGLE_THICKNESS + 0.005) / Math.cos(angleRad);
  const deckTiltZ = slopeDownTowardSignX ? -signX * angleRad : signX * angleRad;

  return (
    <group>
      {segments.map((seg) => {
        const segLen = seg.end - seg.start;
        if (segLen <= 0.01) return null;
        const step = (seg.index % 2) * 0.0014;
        const zCenter = -runLen / 2 + (seg.start + seg.end) / 2;
        const outerX = baseOuterX + signX * step;
        const yTop = topEdgeY + step;

        return (
          <group key={`${keyPrefix}-eave-flash-${seg.index}`} position={[outerX, yTop, zCenter]}>
            <mesh position={[signX * (flashingT / 2), verticalBarCenterY, 0]} castShadow receiveShadow>
              <boxGeometry args={[flashingT, verticalBarH, segLen]} />
              <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
            </mesh>
            {slopeDownTowardSignX && (
              <mesh
                position={[signX * (flashingT + 0.007), -dropLeg - 0.005, 0]}
                rotation={[0, 0, signX * 0.65]}
                castShadow
              >
                <boxGeometry args={[flashingT, 0.016, segLen]} />
                <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
              </mesh>
            )}
            <group rotation={[0, 0, deckTiltZ]}>
              <mesh position={[-signX * (deckLeg / 2), flashingT / 2, 0]} castShadow receiveShadow>
                <boxGeometry args={[deckLeg, flashingT, segLen]} />
                <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
              </mesh>
            </group>
          </group>
        );
      })}
    </group>
  );
}

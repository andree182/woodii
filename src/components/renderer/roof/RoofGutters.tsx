import { useMemo } from 'react';
import { Shape } from 'three';
import { RoofCoversConfig } from '../../../types';
import { RoofEnvelopeMetrics, RoofGutterRunPlacement } from '../../../utils/framing/roofGenerator';
import { getMetalVisual } from './roofHelpers';

/** Half-round open trough 2D profile (top rim at y=0, bottom at y=-radius). */
function createHalfRoundGutterShape(radius: number, wallT: number): Shape {
  const shape = new Shape();
  const steps = 16;
  const innerR = Math.max(0.01, radius - wallT);
  for (let i = 0; i <= steps; i++) {
    const a = -(i / steps) * Math.PI;
    const px = Math.cos(a) * radius;
    const py = Math.sin(a) * radius;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  for (let i = steps; i >= 0; i--) {
    const a = -(i / steps) * Math.PI;
    shape.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
  }
  shape.closePath();
  return shape;
}

/** Half-disc end cap shape matching gutter trough radius. */
function createGutterEndCapShape(radius: number): Shape {
  const shape = new Shape();
  const steps = 16;
  shape.moveTo(radius, 0);
  for (let i = 1; i <= steps; i++) {
    const a = -(i / steps) * Math.PI;
    shape.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
  }
  shape.closePath();
  return shape;
}

interface RoofGuttersProps {
  gutterRuns: RoofGutterRunPlacement[];
  envelope: RoofEnvelopeMetrics;
  depth: number;
  roofCovers: Required<RoofCoversConfig>;
}

/** Renders half-round gutter troughs, end caps, brackets, drop outlets, and downspouts to grade. */
export function RoofGutters({ gutterRuns, envelope, depth, roofCovers }: RoofGuttersProps) {
  const gutterLen = envelope.roofDepth + 0.012;
  const gutterR = envelope.gutterR;

  const { troughArgs, capArgs } = useMemo(() => {
    const gutterWallT = 0.005;
    const troughShape = createHalfRoundGutterShape(gutterR, gutterWallT);
    const capShape = createGutterEndCapShape(gutterR + 0.002);
    return {
      troughArgs: [troughShape, { depth: gutterLen, bevelEnabled: false }] as [
        Shape,
        { depth: number; bevelEnabled: false }
      ],
      capArgs: [capShape, { depth: 0.006, bevelEnabled: false }] as [
        Shape,
        { depth: number; bevelEnabled: false }
      ],
    };
  }, [gutterR, gutterLen]);

  if (gutterRuns.length === 0) return null;

  const metal = getMetalVisual(roofCovers.gutterMaterial);
  const { roofDepth, halfGableWidth, gutterShoeY } = envelope;

  // Brackets spaced every <= 0.60m along Z
  const bracketCount = Math.max(2, Math.ceil(roofDepth / 0.6) + 1);
  const bracketPositions: number[] = [];
  for (let i = 0; i < bracketCount; i++) {
    const t = bracketCount === 1 ? 0.5 : i / (bracketCount - 1);
    bracketPositions.push(-roofDepth / 2 + 0.06 + t * Math.max(0.05, roofDepth - 0.12));
  }

  const pipeR = Math.max(0.025, roofCovers.downspoutDiameter / 2);
  const downspoutZ = Math.max(-depth / 2 + 0.12, depth / 2 - 0.14);

  return (
    <>
      {gutterRuns.map((run) => {
        const { key: keyPrefix, signX, xFasciaOuter, gutterX, gutterRimY, gutterBottomY } = run;
        const wallPipeX = signX * (halfGableWidth + pipeR + 0.028);
        const dx = Math.abs(gutterX - wallPipeX);
        const yOutletBottom = gutterBottomY - 0.055;
        const yShoe = gutterShoeY;
        const hasSwanNeck = dx > 0.03;
        const yElbowTop = yOutletBottom;
        const yElbowBot = hasSwanNeck ? Math.max(yShoe + 0.15, yElbowTop - dx) : yElbowTop;
        const swanLen = hasSwanNeck ? Math.hypot(dx, yElbowTop - yElbowBot) : 0;
        const swanAngleZ = hasSwanNeck ? -signX * Math.atan2(dx, yElbowTop - yElbowBot) : 0;
        const vertStartY = hasSwanNeck ? yElbowBot : yOutletBottom;
        const vertLen = Math.max(0.1, vertStartY - yShoe);
        const pipeX = hasSwanNeck ? wallPipeX : gutterX;

        const clampCount = Math.max(2, Math.ceil(vertLen / 1.5) + 1);
        const clampYs: number[] = [];
        for (let i = 0; i < clampCount; i++) {
          const t = clampCount === 1 ? 0.5 : i / (clampCount - 1);
          clampYs.push(yShoe + 0.15 + t * Math.max(0.05, vertLen - 0.25));
        }

        return (
          <group key={`${keyPrefix}-gutter-run`}>
            {/* Half-round gutter trough */}
            <mesh position={[gutterX, gutterRimY, -gutterLen / 2]} castShadow receiveShadow>
              <extrudeGeometry args={troughArgs} />
              <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
            </mesh>

            {/* Front & back end caps */}
            <mesh position={[gutterX, gutterRimY, gutterLen / 2]} castShadow>
              <extrudeGeometry args={capArgs} />
              <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
            </mesh>
            <mesh position={[gutterX, gutterRimY, -gutterLen / 2 - 0.006]} castShadow>
              <extrudeGeometry args={capArgs} />
              <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
            </mesh>

            {/* Gutter mounting brackets */}
            {bracketPositions.map((bz, idx) => (
              <group key={`${keyPrefix}-bracket-${idx}`} position={[0, 0, bz]}>
                <mesh position={[(xFasciaOuter + gutterX - signX * gutterR) / 2, gutterRimY - gutterR * 0.45, 0]}>
                  <boxGeometry args={[Math.abs(gutterX - signX * gutterR - xFasciaOuter) + 0.008, 0.012, 0.022]} />
                  <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
                </mesh>
                <mesh position={[gutterX, gutterBottomY - 0.005, 0]}>
                  <boxGeometry args={[gutterR * 1.6, 0.008, 0.022]} />
                  <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
                </mesh>
              </group>
            ))}

            {/* Drop outlet funnel */}
            <mesh position={[gutterX, gutterBottomY - 0.028, downspoutZ]} castShadow>
              <cylinderGeometry args={[pipeR * 1.25, pipeR * 1.02, 0.065, 14]} />
              <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
            </mesh>

            {/* Overhang swan-neck offset pipe + 2 elbow collars */}
            {hasSwanNeck && (
              <>
                <mesh position={[gutterX, yElbowTop, downspoutZ]} castShadow>
                  <sphereGeometry args={[pipeR * 1.12, 12, 10]} />
                  <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
                </mesh>
                <mesh
                  position={[(gutterX + wallPipeX) / 2, (yElbowTop + yElbowBot) / 2, downspoutZ]}
                  rotation={[0, 0, swanAngleZ]}
                  castShadow
                >
                  <cylinderGeometry args={[pipeR, pipeR, swanLen, 14]} />
                  <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
                </mesh>
                <mesh position={[wallPipeX, yElbowBot, downspoutZ]} castShadow>
                  <sphereGeometry args={[pipeR * 1.12, 12, 10]} />
                  <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
                </mesh>
              </>
            )}

            {/* Main vertical downspout pipe */}
            <mesh position={[pipeX, yShoe + vertLen / 2, downspoutZ]} castShadow receiveShadow>
              <cylinderGeometry args={[pipeR, pipeR, vertLen, 14]} />
              <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
            </mesh>

            {/* Bottom discharge elbow & outward kick-out shoe (above Y=0) */}
            <mesh position={[pipeX, yShoe, downspoutZ]} castShadow>
              <sphereGeometry args={[pipeR * 1.12, 12, 10]} />
              <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
            </mesh>
            <mesh
              position={[pipeX + signX * 0.048, yShoe - 0.048, downspoutZ]}
              rotation={[0, 0, signX * (Math.PI / 4)]}
              castShadow
            >
              <cylinderGeometry args={[pipeR * 1.02, pipeR * 1.02, 0.13, 14]} />
              <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
            </mesh>

            {/* Wall pipe clamps */}
            {clampYs.map((cy, idx) => (
              <group key={`${keyPrefix}-clamp-${idx}`} position={[0, cy, downspoutZ]}>
                <mesh position={[pipeX, 0, 0]}>
                  <cylinderGeometry args={[pipeR + 0.006, pipeR + 0.006, 0.022, 14]} />
                  <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
                </mesh>
                <mesh position={[(pipeX + signX * halfGableWidth) / 2, 0, 0]}>
                  <boxGeometry args={[Math.abs(pipeX - signX * halfGableWidth), 0.014, 0.016]} />
                  <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
                </mesh>
              </group>
            ))}
          </group>
        );
      })}
    </>
  );
}

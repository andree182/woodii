import { useMemo } from 'react';
import { FrontSide, Shape, Side } from 'three';
import {
  ProjectState,
  RoofCoversConfig,
  SideCoverConfig,
  TopCoverConfig,
  UIState,
  WallLayersConfig,
} from '../../../types';
import {
  RAFTER_HEIGHT,
  RoofEnvelopeMetrics,
  SHINGLE_THICKNESS,
  computeShingleRows,
} from '../../../utils/framing/roofGenerator';
import { clipRectToRoofPlanes } from '../../../utils/wallGeometry';
import { createCenteredSlopeShape } from './roofHelpers';
import { RoofGableTrim, RoofSoffit } from './RoofTrims';
import { RoofGableFlashing } from './RoofFlashing';

interface MaterialPropsShape {
  color: string;
  opacity: number;
  transparent: boolean;
  wireframe: boolean;
  depthWrite: boolean;
  side: Side;
}

interface RoofSlopeAssemblyProps {
  partKey: string;
  posX: number;
  posY: number;
  rotation: [number, number, number];
  angleRad: number;
  eaveOverhang: number;
  envelope: RoofEnvelopeMetrics;
  topCover: TopCoverConfig;
  roofCovers: Required<RoofCoversConfig>;
  mode: UIState['seeThroughMode'];
  isSelected: boolean;
  isHovered: boolean;
  matProps: MaterialPropsShape;
  isFlat?: boolean;
  onSelect: () => void;
  onHoverStart: (partKey: string) => void;
  onHoverEnd: (partKey: string) => void;
}

function RoofSheathingSlope({
  slopeW,
  slopeL,
  angleRad,
  topCover,
}: {
  slopeW: number;
  slopeL: number;
  angleRad: number;
  topCover: TopCoverConfig;
}) {
  if (topCover.sheetingMaterial === 'none') return null;
  const sheetW = 2.5;
  const sheetH = topCover.sheetingMaterial === 'osb_625' ? 0.625 : 1.25;
  const sheetT = topCover.sheetingThickness || 0.015;
  const gap = 0.003;

  // Align OSB sheathing flush with the top face of the plumb-cut rafters (y = RAFTER_HEIGHT)
  const xStartOffset = -RAFTER_HEIGHT * Math.tan(angleRad);
  const numRows = Math.ceil(slopeL / (sheetH + gap));
  const panels: React.ReactNode[] = [];

  for (let r = 0; r < numRows; r++) {
    const px = r * (sheetH + gap);
    if (px >= slopeL - 0.01) break;
    const ph = Math.min(sheetH, slopeL - px) - gap;

    const zOffset = (r % 2) * (sheetW / 2);
    let pz = -slopeW / 2 - zOffset;
    let panelIdx = 0;

    while (pz < slopeW / 2) {
      const zStart = Math.max(-slopeW / 2, pz);
      const zEnd = Math.min(slopeW / 2, pz + sheetW);
      const pw = zEnd - zStart - gap;

      if (pw > 0.05 && ph > 0.05) {
        panels.push(
          <mesh
            key={`sheathing-${r}-${panelIdx}`}
            position={[xStartOffset + px + ph / 2, RAFTER_HEIGHT + 0.0015 + sheetT / 2, (zStart + zEnd) / 2]}
          >
            <boxGeometry args={[ph, sheetT, pw]} />
            <meshStandardMaterial color="#bfa37a" roughness={0.8} polygonOffset polygonOffsetFactor={0.5} polygonOffsetUnits={0.5} />
          </mesh>
        );
      }
      pz += sheetW;
      panelIdx++;
    }
  }
  return <group>{panels}</group>;
}

function RoofShinglesSlope({
  slopeW,
  slopeL,
  angleRad,
  shingleBaseHeight,
  topCover,
}: {
  slopeW: number;
  slopeL: number;
  angleRad: number;
  shingleBaseHeight: number;
  topCover: TopCoverConfig;
}) {
  const sW = topCover.width;
  const sH = topCover.height;
  const expW = topCover.visibleWidth || sW;
  const expH = topCover.visibleHeight || sH;
  const numCols = Math.ceil(slopeW / expW);
  const color = topCover.material === 'shingles' ? '#3e3e3e' : topCover.material === 'tiles' ? '#b24a2c' : '#7f8c8d';

  const rows = useMemo(
    () => computeShingleRows(slopeL, shingleBaseHeight, angleRad, sH, expH, topCover.material === 'plates'),
    [slopeL, shingleBaseHeight, angleRad, sH, expH, topCover.material]
  );

  const shingles: React.ReactNode[] = [];
  for (const row of rows) {
    for (let c = 0; c < numCols; c++) {
      const zStart = -slopeW / 2 + c * expW;
      const zEnd = Math.min(slopeW / 2, zStart + expW);
      const wZ = zEnd - zStart;
      if (wZ <= 0.01) continue;

      shingles.push(
        <mesh
          key={`shingle-${row.rowIndex}-${c}`}
          position={[row.centerX, row.centerY, zStart + wZ / 2]}
          rotation={[0, 0, row.tiltAngle]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[row.lengthAlongSlope, SHINGLE_THICKNESS, wZ - 0.002]} />
          <meshStandardMaterial color={color} roughness={0.6} metalness={topCover.material === 'plates' ? 0.8 : 0.1} />
        </mesh>
      );
    }
  }
  return <group>{shingles}</group>;
}

export function RoofSlopeAssembly({
  partKey,
  posX,
  posY,
  rotation,
  angleRad,
  eaveOverhang,
  envelope,
  topCover,
  roofCovers,
  mode,
  isSelected,
  isHovered,
  matProps,
  isFlat = false,
  onSelect,
  onHoverStart,
  onHoverEnd,
}: RoofSlopeAssemblyProps) {
  const { roofDepth, roofLayerHeight, slopeLength, shingleBaseHeight } = envelope;
  const gableThickness = roofCovers.gableMaterial !== 'none' ? roofCovers.gableThickness : 0;

  const slopeExtrudeArgs = useMemo<[Shape, { depth: number; bevelEnabled: false }]>(
    () => [
      createCenteredSlopeShape(slopeLength, roofLayerHeight, angleRad),
      { depth: roofDepth, bevelEnabled: false },
    ],
    [slopeLength, roofLayerHeight, angleRad, roofDepth]
  );

  const activeColor = isSelected ? '#ff8c00' : matProps.color;
  const slopeOpacity = mode === 'seeThrough' && isHovered ? matProps.opacity * 0.25 : matProps.opacity;

  return (
    <group position={[posX, posY, 0]} rotation={rotation}>
      {mode === 'sheathing' ? (
        <>
          {roofCovers.soffitMaterial !== 'none' && eaveOverhang > 0.01 && (() => {
            const eaveSlopeLen = Math.min(slopeLength, isFlat ? eaveOverhang : eaveOverhang / Math.cos(angleRad));
            return (
              <>
                <group position={[slopeLength - eaveSlopeLen, 0, 0]}>
                  <RoofSoffit lengthZ={roofDepth - gableThickness * 2} lengthX={eaveSlopeLen} roofCovers={roofCovers} />
                </group>
                {isFlat && (
                  <group position={[0, 0, 0]}>
                    <RoofSoffit lengthZ={roofDepth - gableThickness * 2} lengthX={eaveSlopeLen} roofCovers={roofCovers} />
                  </group>
                )}
              </>
            );
          })()}

          <RoofSheathingSlope slopeW={roofDepth} slopeL={slopeLength} angleRad={angleRad} topCover={topCover} />
          <RoofShinglesSlope
            slopeW={roofDepth}
            slopeL={slopeLength}
            angleRad={angleRad}
            shingleBaseHeight={shingleBaseHeight}
            topCover={topCover}
          />
          {roofCovers.gableMaterial !== 'none' && (
            <>
              <RoofGableTrim
                slopeLength={slopeLength}
                zPos={roofDepth / 2 - gableThickness / 2 + 0.0015}
                angleRad={angleRad}
                roofCovers={roofCovers}
                isFlat={isFlat}
              />
              <RoofGableTrim
                slopeLength={slopeLength}
                zPos={-roofDepth / 2 + gableThickness / 2 - 0.0015}
                angleRad={angleRad}
                roofCovers={roofCovers}
                isFlat={isFlat}
              />
            </>
          )}
          <RoofGableFlashing
            envelope={envelope}
            angleRad={angleRad}
            roofCovers={roofCovers}
            mode={mode}
            isFlat={isFlat}
          />
        </>
      ) : (
        <group>
          <mesh
            position={[slopeLength / 2, 0, -roofDepth / 2]}
            castShadow
            receiveShadow
            onClick={(e) => {
              e.stopPropagation();
              onSelect();
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverStart(partKey);
            }}
            onPointerOut={() => {
              onHoverEnd(partKey);
            }}
          >
            <extrudeGeometry args={slopeExtrudeArgs} />
            <meshStandardMaterial
              key={matProps.transparent ? 'transparent' : 'opaque'}
              {...matProps}
              color={activeColor}
              opacity={slopeOpacity}
              side={FrontSide}
              roughness={0.5}
            />
          </mesh>

          {mode === 'solid' && (
            <RoofShinglesSlope
              slopeW={roofDepth}
              slopeL={slopeLength}
              angleRad={angleRad}
              shingleBaseHeight={shingleBaseHeight}
              topCover={topCover}
            />
          )}
          {mode === 'solid' && roofCovers.gableMaterial !== 'none' && (
            <>
              <RoofGableTrim
                slopeLength={slopeLength}
                zPos={roofDepth / 2 - gableThickness / 2 + 0.0015}
                angleRad={angleRad}
                roofCovers={roofCovers}
                isFlat={isFlat}
              />
              <RoofGableTrim
                slopeLength={slopeLength}
                zPos={-roofDepth / 2 + gableThickness / 2 - 0.0015}
                angleRad={angleRad}
                roofCovers={roofCovers}
                isFlat={isFlat}
              />
            </>
          )}
          {mode === 'solid' && (
            <RoofGableFlashing
              envelope={envelope}
              angleRad={angleRad}
              roofCovers={roofCovers}
              mode={mode}
              isFlat={isFlat}
            />
          )}
        </group>
      )}
    </group>
  );
}

/** Renders ridge cap shingles / flashing covering the saddle roof ridge seam. */
export function RoofRidgeCap({
  ridgeLenZ,
  ridgeApexY,
  angleRad,
  topCover,
}: {
  ridgeLenZ: number;
  ridgeApexY: number;
  angleRad: number;
  topCover: TopCoverConfig;
}) {
  const color = topCover.material === 'shingles' ? '#363636' : topCover.material === 'tiles' ? '#a23f24' : '#707d7e';
  const capLegWidth = 0.15;
  const capT = SHINGLE_THICKNESS * 1.4;
  const pieceLenZ =
    topCover.material === 'plates' ? ridgeLenZ : Math.min(0.33, Math.max(0.15, topCover.visibleWidth * 0.33));
  const numPieces = Math.max(1, Math.ceil(ridgeLenZ / pieceLenZ));
  const pieces: React.ReactNode[] = [];

  for (let i = 0; i < numPieces; i++) {
    const zStart = -ridgeLenZ / 2 + i * pieceLenZ;
    const zEnd = Math.min(ridgeLenZ / 2, zStart + pieceLenZ);
    const pzLen = zEnd - zStart;
    if (pzLen <= 0.005) continue;
    const rz = zStart + pzLen / 2;
    const zGap = numPieces > 1 ? 0.002 : 0;
    const liftY = (i % 2) * 0.0006;

    pieces.push(
      <group key={`ridge-cap-${i}`} position={[0, ridgeApexY + liftY, rz]}>
        <group rotation={[0, 0, -angleRad]}>
          <mesh position={[capLegWidth / 2 + 0.001, capT / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[capLegWidth, capT, pzLen - zGap]} />
            <meshStandardMaterial color={color} roughness={0.6} metalness={topCover.material === 'plates' ? 0.8 : 0.1} />
          </mesh>
        </group>
        <group rotation={[0, Math.PI, -angleRad]}>
          <mesh position={[capLegWidth / 2 + 0.001, capT / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[capLegWidth, capT, pzLen - zGap]} />
            <meshStandardMaterial color={color} roughness={0.6} metalness={topCover.material === 'plates' ? 0.8 : 0.1} />
          </mesh>
        </group>
      </group>
    );
  }
  return <group>{pieces}</group>;
}

interface RoofGableFillingsProps {
  envelope: RoofEnvelopeMetrics;
  depth: number;
  angleRad: number;
  wallLayers: WallLayersConfig;
  wallPreset: ProjectState['wallPreset'];
  wallCovers: { external: SideCoverConfig; internal: SideCoverConfig };
  mode: UIState['seeThroughMode'];
  isSelected: boolean;
  hoveredPart: string | null;
  onHoverStart: (partKey: string) => void;
  onHoverEnd: (partKey: string) => void;
}

/** Renders gable triangle wall fillings & sheathing panels when an attic floor separates the top floor from the gable. */
export function RoofGableFillings({
  envelope,
  depth,
  angleRad,
  wallLayers,
  wallPreset,
  wallCovers,
  mode,
  isSelected,
  hoveredPart,
  onHoverStart,
  onHoverEnd,
}: RoofGableFillingsProps) {
  const { halfGableWidth, topElevation } = envelope;
  const { outer, middle, inner } = wallLayers;
  const T = outer + middle + inner;

  const { layers, solidExtrudeByLayer, sheathingPanelsByLayer } = useMemo(() => {
    const activeLayers = [
      {
        suffix: 'outer',
        zOffset: inner + middle,
        depth: outer,
        color: wallPreset === 'diffusion_closed' ? '#5c3a21' : '#8b5a2b',
        opacity: mode === 'seeThrough' ? 0.15 : 1.0,
        xOffset: outer,
      },
      {
        suffix: 'middle',
        zOffset: inner,
        depth: wallPreset === 'diffusion_closed' ? 0 : middle,
        color: '#ded29e',
        opacity: mode === 'seeThrough' ? 0.25 : 1.0,
        xOffset: outer,
      },
      {
        suffix: 'inner',
        zOffset: 0,
        depth: inner,
        color: wallPreset === 'diffusion_open' ? '#d2b48c' : '#e6e6e6',
        opacity: mode === 'seeThrough' ? 0.5 : 1.0,
        xOffset: outer + middle,
      },
    ].filter((l) => l.depth > 0.001);

    const solidMap = new Map<string, [Shape, { depth: number; bevelEnabled: false }]>();
    const sheathingMap = new Map<
      string,
      { keySuffix: string; zOffset: number; extrudeArgs: [Shape, { depth: number; bevelEnabled: false }] }[]
    >();
    const tanA = Math.tan(angleRad);

    if (mode === 'sheathing') {
      const buildSheathing = (
        layer: { suffix: string; zOffset: number; depth: number; xOffset: number },
        config: SideCoverConfig
      ) => {
        const w = halfGableWidth - layer.xOffset;
        const maxH = w * tanA;
        if (w <= 0.02 || maxH <= 0.02) return [];

        const isPanel = config.material.startsWith('osb') || config.material === 'plasterboard';
        const sheetW = config.length;
        const sheetH = config.width;
        const gap = isPanel ? 0.003 : (config.gap || 0.01);
        const numRows = Math.ceil(maxH / (sheetH + gap));
        const gablePlanes = [
          { slope: tanA, intercept: w * tanA },
          { slope: -tanA, intercept: w * tanA },
        ];
        const extrudeOpts: { depth: number; bevelEnabled: false } = { depth: layer.depth, bevelEnabled: false };
        const zNudge = layer.suffix === 'outer' ? 0.0015 : -0.0015;

        const panels: { keySuffix: string; zOffset: number; extrudeArgs: [Shape, { depth: number; bevelEnabled: false }] }[] = [];
        for (let r = 0; r < numRows; r++) {
          const py = r * (sheetH + gap);
          if (py >= maxH - 0.005) break;
          const ph = Math.min(sheetH, maxH - py);
          const xShift = isPanel ? (r % 2) * (sheetW / 2) : 0;
          let px = -w - xShift;
          let panelIdx = 0;

          while (px < w) {
            const xStart = Math.max(-w, px);
            const xEnd = Math.min(w, px + sheetW);
            const poly = clipRectToRoofPlanes(xStart, xEnd, py, py + ph, gablePlanes);
            if (poly) {
              const shape = new Shape();
              shape.moveTo(poly[0][0], poly[0][1]);
              for (let i = 1; i < poly.length; i++) {
                shape.lineTo(poly[i][0], poly[i][1]);
              }
              shape.closePath();
              panels.push({
                keySuffix: `${layer.suffix}-${r}-${panelIdx}`,
                zOffset: layer.zOffset + zNudge,
                extrudeArgs: [shape, extrudeOpts],
              });
            }
            px += sheetW + gap;
            panelIdx++;
          }
        }
        return panels;
      };

      for (const layer of activeLayers) {
        if (layer.suffix === 'outer' && wallCovers.external.material !== 'none') {
          sheathingMap.set('outer', buildSheathing(layer, wallCovers.external));
        } else if (layer.suffix === 'inner' && wallCovers.internal.material !== 'none') {
          sheathingMap.set('inner', buildSheathing(layer, wallCovers.internal));
        }
      }
    } else {
      for (const layer of activeLayers) {
        const shape = new Shape();
        const w = halfGableWidth - layer.xOffset;
        shape.moveTo(-w, 0);
        shape.lineTo(0, w * tanA);
        shape.lineTo(w, 0);
        shape.closePath();
        solidMap.set(layer.suffix, [shape, { depth: layer.depth, bevelEnabled: false }]);
      }
    }

    return { layers: activeLayers, solidExtrudeByLayer: solidMap, sheathingPanelsByLayer: sheathingMap };
  }, [outer, middle, inner, wallPreset, mode, angleRad, halfGableWidth, wallCovers.external, wallCovers.internal]);

  const gableEnds: { key: string; zPos: number; rotY: number }[] = [
    { key: 'front', zPos: depth / 2 - T / 2, rotY: 0 },
    { key: 'back', zPos: -depth / 2 + T / 2, rotY: Math.PI },
  ];

  const getCoverColor = (config: SideCoverConfig) =>
    isSelected
      ? '#ff8c00'
      : config.material === 'plasterboard'
        ? '#eeeeee'
        : config.material.startsWith('osb')
          ? '#bfa37a'
          : '#8b5a2b';

  return (
    <>
      {gableEnds.map((end) => (
        <group key={end.key} position={[0, topElevation, end.zPos]} rotation={[0, end.rotY, 0]}>
          {layers.map((layer) => {
            if (mode === 'sheathing') {
              const config = layer.suffix === 'outer' ? wallCovers.external : layer.suffix === 'inner' ? wallCovers.internal : null;
              const panels = sheathingPanelsByLayer.get(layer.suffix);
              if (!config || !panels || panels.length === 0) return null;
              const layerColor = getCoverColor(config);
              return (
                <group key={`${end.key}-gable-${layer.suffix}`}>
                  {panels.map((p) => (
                    <mesh
                      key={`${end.key}-gable-${p.keySuffix}`}
                      position={[0, 0.001, p.zOffset]}
                      castShadow
                      receiveShadow
                    >
                      <extrudeGeometry args={p.extrudeArgs} />
                      <meshStandardMaterial color={layerColor} roughness={0.7} />
                    </mesh>
                  ))}
                </group>
              );
            }

            const extrudeArgs = solidExtrudeByLayer.get(layer.suffix);
            if (!extrudeArgs) return null;
            const gableKey = `gable-${end.key}`;
            const gableOpacity = mode === 'seeThrough' && hoveredPart === gableKey ? layer.opacity * 0.25 : layer.opacity;
            return (
              <mesh
                key={`${end.key}-gable-${layer.suffix}`}
                position={[0, 0, layer.zOffset]}
                castShadow
                receiveShadow
                onPointerOver={(e) => {
                  e.stopPropagation();
                  onHoverStart(gableKey);
                }}
                onPointerOut={() => {
                  onHoverEnd(gableKey);
                }}
              >
                <extrudeGeometry args={extrudeArgs} />
                <meshStandardMaterial
                  key={mode === 'seeThrough' ? 'transparent' : 'opaque'}
                  color={isSelected ? '#ff8c00' : layer.color}
                  roughness={0.7}
                  transparent={mode === 'seeThrough'}
                  opacity={gableOpacity}
                  depthWrite={mode !== 'seeThrough'}
                  side={FrontSide}
                />
              </mesh>
            );
          })}
        </group>
      ))}
    </>
  );
}

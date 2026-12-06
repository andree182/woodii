import { useState } from 'react';
import { useProjectStore } from '../../store';
import { FrontSide, Shape } from 'three';
import { getMaterialProps } from './materialProps';
import {
  DEFAULT_ROOF_COVERS,
  clipRectToRoofPlanes,
  getTotalBuildingWallHeight,
  isRoofFloorEnabled,
} from '../../utils/wallGeometry';
import { SideCoverConfig } from '../../types';
import {
  RAFTER_HEIGHT,
  SHINGLE_THICKNESS,
  computeShingleRows,
  getGableOverhang,
} from '../../utils/framing/roofGenerator';

export default function RoofRenderer() {
  const [hoveredPart, setHoveredPart] = useState<string | null>(null);
  const dimensions = useProjectStore((state) => state.dimensions);
  const floors = useProjectStore((state) => state.floors);
  const roof = useProjectStore((state) => state.roof);
  const uiState = useProjectStore((state) => state.uiState);
  const wallLayers = useProjectStore((state) => state.wallLayers);
  const wallPreset = useProjectStore((state) => state.wallPreset);
  const wallCovers = useProjectStore((state) => state.wallCovers);
  const topCover = useProjectStore((state) => state.topCover);
  const roofCovers = useProjectStore((state) => state.roofCovers) || DEFAULT_ROOF_COVERS;
  const structuralConfig = useProjectStore((state) => state.structuralConfig);
  const selectObject = useProjectStore((state) => state.selectObject);

  const { width, depth } = dimensions;
  const topElevation = getTotalBuildingWallHeight(floors, dimensions, structuralConfig);

  if (uiState.seeThroughMode === 'studsOnly') return null;

  const { overhang: eaveOverhang, inclination, type } = roof;
  const gableOverhang = getGableOverhang(roof);
  const angleRad = (inclination * Math.PI) / 180;
  const wallThickness = floors[0]?.walls[0]?.thickness || 0.15;
  const gableThickness = roofCovers.gableMaterial !== 'none' ? roofCovers.gableThickness : 0;
  // Total roof depth along Z matches framing (fly rafters tucked inside gable wind boards) across all view modes
  const roofDepth = depth + gableOverhang * 2;
  const sheetT = topCover.sheetingMaterial !== 'none' ? (topCover.sheetingThickness || 0.015) : 0;
  // Unified physical roof layer height (rafters + sheathing) so solid/seeThrough matches sheathing/studsOnly identically
  const roofLayerHeight = RAFTER_HEIGHT + sheetT;

  // Slope Geometry details
  let slopeLength = 0;
  const halfGableWidth = width / 2 + wallThickness * 0.5;
  const halfRoofWidth = halfGableWidth + eaveOverhang;

  if (type === 'flat') {
    slopeLength = (width + wallThickness) / Math.cos(angleRad) + eaveOverhang * 2;
  } else {
    slopeLength = halfRoofWidth / Math.cos(angleRad);
  }

  const matProps = getMaterialProps(uiState.selectedId, uiState.seeThroughMode, 'roof', '#a05040');
  const mode = uiState.seeThroughMode;

  // Helper: Renders soffit ceiling boards under the overhang
  const renderSoffit = (lengthZ: number, lengthX: number) => {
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
  };

  // Helper: Renders sheathing panels (OSB sheets) laid horizontally across rafters
  const renderSheathingSlope = (slopeW: number, slopeL: number) => {
    if (topCover.sheetingMaterial === 'none') return null;
    const sheetW = 2.50; // length along Z
    const sheetH = topCover.sheetingMaterial === 'osb_625' ? 0.625 : 1.25; // width along slope X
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
  };

  // Helper: Renders repeating shingles/tiles with plumb-cut aligned ridge & eave bounds
  const renderShinglesSlope = (slopeW: number, slopeL: number) => {
    const sW = topCover.width;
    const sH = topCover.height;
    const expW = topCover.visibleWidth || sW;
    const expH = topCover.visibleHeight || sH;

    const numCols = Math.ceil(slopeW / expW);
    const shingles: React.ReactNode[] = [];

    const color = topCover.material === 'shingles' ? '#3e3e3e' : (topCover.material === 'tiles' ? '#b24a2c' : '#7f8c8d');
    const baseHeight = mode === 'sheathing' ? roofLayerHeight + 0.003 : roofLayerHeight + 0.0015;

    const rows = computeShingleRows(
      slopeL,
      baseHeight,
      angleRad,
      sH,
      expH,
      topCover.material === 'plates'
    );

    for (const row of rows) {
      for (let c = 0; c < numCols; c++) {
        const zStart = -slopeW / 2 + c * expW;
        const zEnd = Math.min(slopeW / 2, zStart + expW);
        const wZ = zEnd - zStart;

        if (wZ <= 0.01) continue;

        const rz = zStart + wZ / 2;

        shingles.push(
          <mesh
            key={`shingle-${row.rowIndex}-${c}`}
            position={[row.centerX, row.centerY, rz]}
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
  };

  // Helper: Renders ridge cap shingles / flashing covering the saddle roof ridge seam
  const renderRidgeCap = (ridgeLenZ: number, ridgeApexY: number) => {
    const color = topCover.material === 'shingles' ? '#363636' : (topCover.material === 'tiles' ? '#a23f24' : '#707d7e');
    const capLegWidth = 0.15;
    const capT = SHINGLE_THICKNESS * 1.4;
    const pieceLenZ = topCover.material === 'plates' ? ridgeLenZ : Math.min(0.33, Math.max(0.15, topCover.visibleWidth * 0.33));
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
  };

  // Helper: creates a sloped parallelogram shape with plumb-cut vertical ends in local coordinates
  const createSlopeShape = (L: number, H: number) => {
    const shape = new Shape();
    const tanTheta = Math.tan(angleRad);
    
    // Bottom-left corner: y = 0
    shape.moveTo(0, 0);
    // Bottom-right corner: y = 0
    shape.lineTo(L, 0);
    // Top-right corner: y = H
    shape.lineTo(L - H * tanTheta, H);
    // Top-left corner: y = H
    shape.lineTo(-H * tanTheta, H);
    shape.closePath();
    return shape;
  };

  // Helper: creates a sloped parallelogram shape centered around x = 0 so Three.js transparent sorting uses the slope's true midpoint
  const createCenteredSlopeShape = (L: number, H: number) => {
    const shape = new Shape();
    const tanTheta = Math.tan(angleRad);
    const halfL = L / 2;

    shape.moveTo(-halfL, 0);
    shape.lineTo(halfL, 0);
    shape.lineTo(halfL - H * tanTheta, H);
    shape.lineTo(-halfL - H * tanTheta, H);
    shape.closePath();
    return shape;
  };

  // Helper: Renders sloped trims (Gable Wind Board) seated cleanly beneath roof sheathing with plumb-cut ends
  const renderGableTrim = (slopeL: number, zPos: number, isFlat = false) => {
    if (roofCovers.gableMaterial === 'none') return null;
    const boardH = roofCovers.gableHeight || 0.18;
    const boardT = roofCovers.gableThickness || 0.02;
    const color = '#5c3a21';

    // Tiny ridge-side inset on saddle roofs prevents left/right gable boards from Z-fighting at X=0
    const ridgeInset = isFlat ? 0 : 0.0015;
    const trimShape = createSlopeShape(Math.max(0.05, slopeL - ridgeInset), boardH);
    const yOffset = RAFTER_HEIGHT - boardH;
    // Compensate horizontal plumb shift when offsetting along local Y so both ends stay strictly plumb with fascia/ridge
    const xOffset = -yOffset * Math.tan(angleRad) + ridgeInset;

    return (
      <mesh position={[xOffset, yOffset, zPos - boardT / 2]} rotation={[0, 0, 0]}>
        <extrudeGeometry args={[trimShape, { depth: boardT, bevelEnabled: false }]} />
        <meshStandardMaterial color={color} roughness={0.7} />
      </mesh>
    );
  };

  // Render method for a single slope group
  const renderSlopeAssembly = (
    partKey: string,
    posX: number,
    posY: number,
    rotation: [number, number, number],
    isFlat = false
  ) => {
    const isSelected = uiState.selectedId === 'roof';
    const activeColor = isSelected ? '#ff8c00' : matProps.color;
    const slopeOpacity =
      mode === 'seeThrough' && hoveredPart === partKey ? matProps.opacity * 0.25 : matProps.opacity;

    return (
      <group position={[posX, posY, 0]} rotation={rotation}>
        {mode === 'sheathing' ? (
          <>
            {/* 1. Rafter Soffit (Bottom Cover) */}
            {roofCovers.soffitMaterial !== 'none' && eaveOverhang > 0.01 && (() => {
              const eaveSlopeLen = Math.min(slopeLength, isFlat ? eaveOverhang : eaveOverhang / Math.cos(angleRad));
              return (
                <>
                  <group position={[slopeLength - eaveSlopeLen, 0, 0]}>
                    {renderSoffit(roofDepth - gableThickness * 2, eaveSlopeLen)}
                  </group>
                  {isFlat && (
                    <group position={[0, 0, 0]}>
                      {renderSoffit(roofDepth - gableThickness * 2, eaveSlopeLen)}
                    </group>
                  )}
                </>
              );
            })()}

            {/* 2. Roof Sheathing */}
            {renderSheathingSlope(roofDepth, slopeLength)}

            {/* 3. Roof Covering (Shingles/Tiles/Plates) */}
            {renderShinglesSlope(roofDepth, slopeLength)}

            {/* 4. Gable Wind Boards */}
            {roofCovers.gableMaterial !== 'none' && (
              <>
                {renderGableTrim(slopeLength, roofDepth / 2 - gableThickness / 2 + 0.0015, isFlat)}
                {renderGableTrim(slopeLength, -roofDepth / 2 + gableThickness / 2 - 0.0015, isFlat)}
              </>
            )}
          </>
        ) : (
          /* Solid or See-through Mode: Render full slope block centered at slopeLength/2 for accurate depth sorting */
          <group>
            {(() => {
              const shape = createCenteredSlopeShape(slopeLength, roofLayerHeight);
              return (
                <mesh
                  position={[slopeLength / 2, 0, -roofDepth / 2]}
                  castShadow
                  receiveShadow
                  onClick={(e) => {
                    e.stopPropagation();
                    selectObject('roof', 'roof');
                  }}
                  onPointerOver={(e) => {
                    e.stopPropagation();
                    setHoveredPart(partKey);
                  }}
                  onPointerOut={() => {
                    setHoveredPart((prev) => (prev === partKey ? null : prev));
                  }}
                >
                  <extrudeGeometry args={[shape, { depth: roofDepth, bevelEnabled: false }]} />
                  <meshStandardMaterial
                    {...matProps}
                    color={activeColor}
                    opacity={slopeOpacity}
                    side={FrontSide}
                    roughness={0.5}
                  />
                </mesh>
              );
            })()}
            
            {/* Show detailed shingles on top of Solid mode for extra premium look */}
            {mode === 'solid' && renderShinglesSlope(roofDepth, slopeLength)}
          </group>
        )}
      </group>
    );
  };

  if (type === 'flat') {
    const halfFlatRoofWidth = (slopeLength / 2) * Math.cos(angleRad);
    const posX = -halfFlatRoofWidth;
    const posY = topElevation + (width / 2 + wallThickness / 2) * Math.tan(angleRad) + (slopeLength / 2) * Math.sin(angleRad);

    // Exact world Y of the top of the roof sheathing at both plumb-cut eave ends
    const yTopLeft = posY + roofLayerHeight / Math.cos(angleRad);
    const yTopRight = posY - slopeLength * Math.sin(angleRad) + roofLayerHeight / Math.cos(angleRad);

    return (
      <group onClick={(e) => { e.stopPropagation(); selectObject('roof', 'roof'); }}>
        {renderSlopeAssembly('flat', posX, posY, [0, 0, -angleRad], true)}

        {/* Eaves Fascia Boards (Vertical Cladding) in sheathing mode */}
        {mode === 'sheathing' && roofCovers.fasciaMaterial !== 'none' && (
          <>
            {/* Low End (Right) Fascia */}
            <mesh
              position={[halfFlatRoofWidth + roofCovers.fasciaThickness / 2 + 0.002, yTopRight - roofCovers.fasciaHeight / 2 - 0.001, 0]}
              rotation={[0, 0, 0]}
            >
              <boxGeometry args={[roofCovers.fasciaThickness, roofCovers.fasciaHeight, roofDepth + 0.006]} />
              <meshStandardMaterial color="#5c3a21" roughness={0.7} />
            </mesh>

            {/* High End (Left) Fascia */}
            <mesh
              position={[-halfFlatRoofWidth - roofCovers.fasciaThickness / 2 - 0.002, yTopLeft - roofCovers.fasciaHeight / 2 - 0.001, 0]}
              rotation={[0, 0, 0]}
            >
              <boxGeometry args={[roofCovers.fasciaThickness, roofCovers.fasciaHeight, roofDepth + 0.006]} />
              <meshStandardMaterial color="#5c3a21" roughness={0.7} />
            </mesh>
          </>
        )}
      </group>
    );
  } else {
    // Gable Shape for front/back triangle gables
    const createGableShape = (xOffset: number) => {
      const shape = new Shape();
      const w = halfGableWidth - xOffset;
      shape.moveTo(-w, 0);
      shape.lineTo(0, w * Math.tan(angleRad));
      shape.lineTo(w, 0);
      shape.closePath();
      return shape;
    };

    const yTopEave = topElevation - eaveOverhang * Math.tan(angleRad) + roofLayerHeight / Math.cos(angleRad);
    const ridgeApexY =
      topElevation +
      halfGableWidth * Math.tan(angleRad) +
      (roofLayerHeight + SHINGLE_THICKNESS * 1.4 + 0.006) / Math.cos(angleRad);

    return (
      <group
        onClick={(e) => {
          e.stopPropagation();
          selectObject('roof', 'roof');
        }}
      >
        {/* Right slope assembly */}
        {renderSlopeAssembly('right', 0, topElevation + halfGableWidth * Math.tan(angleRad), [0, 0, -angleRad])}

        {/* Left slope assembly */}
        {renderSlopeAssembly('left', 0, topElevation + halfGableWidth * Math.tan(angleRad), [0, Math.PI, -angleRad])}

        {/* Ridge Cap covering the saddle roof ridge line in sheathing & solid modes */}
        {(mode === 'sheathing' || mode === 'solid') && renderRidgeCap(roofDepth, ridgeApexY)}

        {/* Eaves Fascia Boards (Vertical Cladding) in sheathing mode */}
        {mode === 'sheathing' && roofCovers.fasciaMaterial !== 'none' && (
          <>
            {/* Right Eave Fascia */}
            <mesh
              position={[halfRoofWidth + roofCovers.fasciaThickness / 2 + 0.002, yTopEave - roofCovers.fasciaHeight / 2 - 0.001, 0]}
              rotation={[0, 0, 0]}
            >
              <boxGeometry args={[roofCovers.fasciaThickness, roofCovers.fasciaHeight, roofDepth + 0.006]} />
              <meshStandardMaterial color="#5c3a21" roughness={0.7} />
            </mesh>

            {/* Left Eave Fascia */}
            <mesh
              position={[-halfRoofWidth - roofCovers.fasciaThickness / 2 - 0.002, yTopEave - roofCovers.fasciaHeight / 2 - 0.001, 0]}
              rotation={[0, 0, 0]}
            >
              <boxGeometry args={[roofCovers.fasciaThickness, roofCovers.fasciaHeight, roofDepth + 0.006]} />
              <meshStandardMaterial color="#5c3a21" roughness={0.7} />
            </mesh>
          </>
        )}

        {/* Gable wall fillings (rendered here only when attic floor separates top floor from gable; otherwise WallRenderer draws full vaulted gable walls) */}
        {!matProps.wireframe && isRoofFloorEnabled(roof) && (() => {
          const { outer, middle, inner } = wallLayers;
          const T = outer + middle + inner;
          const isSelected = uiState.selectedId === 'roof';
          const layers = [
            { suffix: 'outer', zOffset: inner + middle, depth: outer, color: wallPreset === 'diffusion_closed' ? '#5c3a21' : '#8b5a2b', opacity: mode === 'seeThrough' ? 0.15 : 1.0, xOffset: outer },
            { suffix: 'middle', zOffset: inner, depth: wallPreset === 'diffusion_closed' ? 0 : middle, color: '#ded29e', opacity: mode === 'seeThrough' ? 0.25 : 1.0, xOffset: outer },
            { suffix: 'inner', zOffset: 0, depth: inner, color: wallPreset === 'diffusion_open' ? '#d2b48c' : '#e6e6e6', opacity: mode === 'seeThrough' ? 0.5 : 1.0, xOffset: outer + middle },
          ].filter((layer) => layer.depth > 0.001);

          const gableEnds: { key: string; zPos: number; rotY: number }[] = [
            { key: 'front', zPos: depth / 2 - T / 2, rotY: 0 },
            { key: 'back', zPos: -depth / 2 + T / 2, rotY: Math.PI },
          ];

          const renderGableSheathingPanels = (
            endKey: string,
            layer: { suffix: string; zOffset: number; depth: number; xOffset: number },
            config: SideCoverConfig
          ) => {
            const w = halfGableWidth - layer.xOffset;
            const tanA = Math.tan(angleRad);
            const maxH = w * tanA;
            if (w <= 0.02 || maxH <= 0.02) return null;

            const isPanel = config.material.startsWith('osb') || config.material === 'plasterboard';
            const sheetW = config.length;
            const sheetH = config.width;
            const gap = isPanel ? 0.003 : (config.gap || 0.01);
            const numRows = Math.ceil(maxH / (sheetH + gap));
            const layerColor = isSelected
              ? '#ff8c00'
              : config.material === 'plasterboard'
                ? '#eeeeee'
                : config.material.startsWith('osb')
                  ? '#bfa37a'
                  : '#8b5a2b';

            const gablePlanes = [
              { slope: tanA, intercept: w * tanA },
              { slope: -tanA, intercept: w * tanA },
            ];

            const panels: React.ReactNode[] = [];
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
                  const zNudge = layer.suffix === 'outer' ? 0.0015 : -0.0015;
                  panels.push(
                    <mesh
                      key={`${endKey}-gable-${layer.suffix}-${r}-${panelIdx}`}
                      position={[0, 0.001, layer.zOffset + zNudge]}
                      castShadow
                      receiveShadow
                    >
                      <extrudeGeometry args={[shape, { depth: layer.depth, bevelEnabled: false }]} />
                      <meshStandardMaterial color={layerColor} roughness={0.7} />
                    </mesh>
                  );
                }
                px += sheetW + gap;
                panelIdx++;
              }
            }
            return <group key={`${endKey}-gable-${layer.suffix}`}>{panels}</group>;
          };

          return (
            <>
              {gableEnds.map((end) => (
                <group key={end.key} position={[0, topElevation, end.zPos]} rotation={[0, end.rotY, 0]}>
                  {layers.map((layer) => {
                    if (mode === 'sheathing') {
                      if (layer.suffix === 'outer' && wallCovers.external.material !== 'none') {
                        return renderGableSheathingPanels(end.key, layer, wallCovers.external);
                      }
                      if (layer.suffix === 'inner' && wallCovers.internal.material !== 'none') {
                        return renderGableSheathingPanels(end.key, layer, wallCovers.internal);
                      }
                      return null;
                    }
                    const shape = createGableShape(layer.xOffset);
                    const gableKey = `gable-${end.key}`;
                    const gableOpacity =
                      mode === 'seeThrough' && hoveredPart === gableKey ? layer.opacity * 0.25 : layer.opacity;
                    return (
                      <mesh
                        key={`${end.key}-gable-${layer.suffix}`}
                        position={[0, 0, layer.zOffset]}
                        castShadow
                        receiveShadow
                        onPointerOver={(e) => {
                          e.stopPropagation();
                          setHoveredPart(gableKey);
                        }}
                        onPointerOut={() => {
                          setHoveredPart((prev) => (prev === gableKey ? null : prev));
                        }}
                      >
                        <extrudeGeometry args={[shape, { depth: layer.depth, bevelEnabled: false }]} />
                        <meshStandardMaterial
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
        })()}
      </group>
    );
  }
}

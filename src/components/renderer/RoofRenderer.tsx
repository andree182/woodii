import { useState } from 'react';
import { useProjectStore } from '../../store';
import { FrontSide, Shape } from 'three';
import { getMaterialProps } from './materialProps';
import {
  clipRectToRoofPlanes,
  getTotalBuildingWallHeight,
  isRoofFloorEnabled,
  resolveRoofCovers,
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
  const rawRoofCovers = useProjectStore((state) => state.roofCovers);
  const roofCovers = resolveRoofCovers(rawRoofCovers);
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

  // Helper: Computes overlapped strip segments [start, end] along a continuous roof edge
  const computeOverlappedSegments = (totalLen: number, pieceLen: number, overlap: number) => {
    const safePiece = Math.max(0.2, pieceLen);
    const safeOverlap = Math.max(0, Math.min(overlap, safePiece * 0.5));
    if (totalLen <= safePiece + 1e-6) {
      return [{ start: 0, end: totalLen, index: 0 }];
    }
    const advance = safePiece - safeOverlap;
    const segments: { start: number; end: number; index: number }[] = [];
    let cursor = 0;
    let idx = 0;
    while (cursor < totalLen - 1e-4) {
      const end = Math.min(totalLen, cursor + safePiece);
      segments.push({ start: cursor, end, index: idx });
      if (end >= totalLen - 1e-4) break;
      cursor += advance;
      idx++;
    }
    return segments;
  };

  const getMetalVisual = (material: string) => {
    switch (material) {
      case 'aluminum':
        return { color: '#9aa3ab', metalness: 0.72, roughness: 0.32 };
      case 'copper':
        return { color: '#a85c38', metalness: 0.78, roughness: 0.32 };
      case 'pvc':
        return { color: '#3a3f44', metalness: 0.1, roughness: 0.55 };
      default:
        return { color: '#2f353b', metalness: 0.65, roughness: 0.36 };
    }
  };

  const fasciaOutOffset = mode === 'sheathing' && roofCovers.fasciaMaterial !== 'none'
    ? roofCovers.fasciaThickness + 0.002
    : 0;

  // Helper: Renders sloped gable/rake 90°-rotated "T" water-stop flashing with visible overlap joints along both Z ends of a slope
  const renderGableFlashing = (slopeL: number, isFlat = false) => {
    if (roofCovers.flashingMaterial === 'none') return null;
    if (mode !== 'sheathing' && mode !== 'solid') return null;

    const metal = getMetalVisual(roofCovers.flashingMaterial);
    const flashingT = 0.004;
    const widthVal = Math.max(0.05, roofCovers.flashingWidth);
    const deckLeg = Math.min(0.11, Math.max(0.045, widthVal * 0.55));
    const dropLeg = Math.min(0.11, Math.max(0.045, widthVal * 0.55));
    // Raised water-stop lip above the roof deck (completes the 90°-rotated "T" profile so water stays on the roof)
    const upstandH = Math.min(0.05, Math.max(0.025, widthVal * 0.28));
    const totalBarH = dropLeg + upstandH;
    const ridgeInset = isFlat ? 0 : 0.002;
    const runLen = Math.max(0.05, slopeL - ridgeInset);
    const shingleTopH = roofLayerHeight + SHINGLE_THICKNESS + (mode === 'sheathing' ? 0.006 : 0.004);
    const segments = computeOverlappedSegments(runLen, roofCovers.flashingPieceLength, roofCovers.flashingOverlap);

    const sides: (-1 | 1)[] = [-1, 1];
    return (
      <group>
        {sides.map((signZ) =>
          segments.map((seg) => {
            const segLen = seg.end - seg.start;
            if (segLen <= 0.01) return null;
            const step = (seg.index % 2) * 0.0014;
            const yTop = shingleTopH + step;
            const xDeckCenter = ridgeInset + seg.start + segLen / 2 - yTop * Math.tan(angleRad);
            const zOuterFace = signZ * (roofDepth / 2 + 0.004 + step);
            const zDeckCenter = signZ * (roofDepth / 2 + 0.004 + step + flashingT - deckLeg / 2);

            const apronShape = createSlopeShape(segLen, totalBarH);
            const yApron = yTop + flashingT - dropLeg;
            const xApron = ridgeInset + seg.start - yApron * Math.tan(angleRad);
            const zApronMin = signZ > 0 ? zOuterFace : zOuterFace - flashingT;

            return (
              <group key={`gable-flash-${signZ}-${seg.index}`}>
                {/* Inward deck stem of the 90°-rotated "T" resting along the roof edge */}
                <mesh position={[xDeckCenter, yTop + flashingT / 2, zDeckCenter]} castShadow receiveShadow>
                  <boxGeometry args={[segLen, flashingT, deckLeg]} />
                  <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
                </mesh>
                {/* Plumb-cut outer vertical bar: downward apron + raised water-stop upstand lip */}
                <mesh position={[xApron, yApron, zApronMin]} castShadow receiveShadow>
                  <extrudeGeometry args={[apronShape, { depth: flashingT, bevelEnabled: false }]} />
                  <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
                </mesh>
              </group>
            );
          })
        )}
      </group>
    );
  };

  // Helper: Renders horizontal eave "L" drip-edge (over gutters) or flat-roof high-edge 90°-rotated "T" water-stop flashing
  const renderEaveFlashing = (
    keyPrefix: string,
    signX: -1 | 1,
    eaveHalfWidth: number,
    yTopEave: number,
    slopeDownTowardSignX: boolean
  ) => {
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

    const runLen = roofDepth + 0.012;
    const segments = computeOverlappedSegments(runLen, roofCovers.flashingPieceLength, roofCovers.flashingOverlap);
    const baseOuterX = signX * (eaveHalfWidth + fasciaOutOffset + 0.003);
    const topEdgeY = yTopEave + (SHINGLE_THICKNESS + (mode === 'sheathing' ? 0.005 : 0.003)) / Math.cos(angleRad);
    // Rotation of top deck flange so it lies flush along the roof slope inward from the edge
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
              {/* Vertical outer bar ("L" downward apron over gutters; 90°-rotated "T" with upstand on flat-roof top edge) */}
              <mesh position={[signX * (flashingT / 2), verticalBarCenterY, 0]} castShadow receiveShadow>
                <boxGeometry args={[flashingT, verticalBarH, segLen]} />
                <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
              </mesh>
              {/* Outward bottom drip kick on "L" eave flashing (channels water cleanly into gutter) */}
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
              {/* Inward roof-edge flange extending along slope */}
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
  };

  // Helper: Half-round open trough 2D profile (top rim at y=0, bottom at y=-radius)
  const createHalfRoundGutterShape = (radius: number, wallT: number) => {
    const shape = new Shape();
    const steps = 16;
    const innerR = Math.max(0.01, radius - wallT);
    // Outer semicircular arc from angle 0 (+X) through -PI/2 (-Y) to -PI (-X)
    for (let i = 0; i <= steps; i++) {
      const a = -(i / steps) * Math.PI;
      const px = Math.cos(a) * radius;
      const py = Math.sin(a) * radius;
      if (i === 0) shape.moveTo(px, py);
      else shape.lineTo(px, py);
    }
    // Inner semicircular arc back from -PI to 0
    for (let i = steps; i >= 0; i--) {
      const a = -(i / steps) * Math.PI;
      shape.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
    }
    shape.closePath();
    return shape;
  };

  // Helper: Half-disc end cap shape matching gutter trough radius
  const createGutterEndCapShape = (radius: number) => {
    const shape = new Shape();
    const steps = 16;
    shape.moveTo(radius, 0);
    for (let i = 1; i <= steps; i++) {
      const a = -(i / steps) * Math.PI;
      shape.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
    }
    shape.closePath();
    return shape;
  };

  // Helper: Renders complete half-round gutter trough, end caps, brackets, drop outlet, and downspout to grade
  const renderGutterRun = (
    keyPrefix: string,
    signX: -1 | 1,
    eaveHalfWidth: number,
    yTopEave: number
  ) => {
    if (roofCovers.gutterMaterial === 'none') return null;
    if (mode !== 'sheathing' && mode !== 'solid') return null;

    const metal = getMetalVisual(roofCovers.gutterMaterial);
    const gutterR = Math.max(0.04, roofCovers.gutterDiameter / 2);
    const gutterWallT = 0.005;
    const gutterLen = roofDepth + 0.012;
    const xFasciaOuter = signX * (eaveHalfWidth + fasciaOutOffset);
    const gutterX = xFasciaOuter + signX * (gutterR + 0.014);
    const gutterRimY = yTopEave - 0.032;
    const gutterBottomY = gutterRimY - gutterR;

    const troughShape = createHalfRoundGutterShape(gutterR, gutterWallT);
    const capShape = createGutterEndCapShape(gutterR + 0.002);

    // Brackets spaced every <= 0.60m along Z
    const bracketCount = Math.max(2, Math.ceil(roofDepth / 0.6) + 1);
    const bracketPositions: number[] = [];
    for (let i = 0; i < bracketCount; i++) {
      const t = bracketCount === 1 ? 0.5 : i / (bracketCount - 1);
      bracketPositions.push(-roofDepth / 2 + 0.06 + t * Math.max(0.05, roofDepth - 0.12));
    }

    // Downspout placement near the front outer side-wall corner
    const pipeR = Math.max(0.025, roofCovers.downspoutDiameter / 2);
    const downspoutZ = Math.max(-depth / 2 + 0.12, depth / 2 - 0.14);
    const wallPipeX = signX * (halfGableWidth + pipeR + 0.028);
    const dx = Math.abs(gutterX - wallPipeX);
    const yOutletBottom = gutterBottomY - 0.055;
    const yShoe = 0.16;
    const hasSwanNeck = dx > 0.03;
    const yElbowTop = yOutletBottom;
    const yElbowBot = hasSwanNeck ? Math.max(yShoe + 0.15, yElbowTop - dx) : yElbowTop;
    const swanLen = hasSwanNeck ? Math.hypot(dx, yElbowTop - yElbowBot) : 0;
    const swanAngleZ = hasSwanNeck ? -signX * Math.atan2(dx, yElbowTop - yElbowBot) : 0;
    const vertStartY = hasSwanNeck ? yElbowBot : yOutletBottom;
    const vertLen = Math.max(0.1, vertStartY - yShoe);
    const pipeX = hasSwanNeck ? wallPipeX : gutterX;

    // Wall pipe clamps every ~1.5m along the vertical pipe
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
          <extrudeGeometry args={[troughShape, { depth: gutterLen, bevelEnabled: false }]} />
          <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
        </mesh>

        {/* Front & back end caps */}
        <mesh position={[gutterX, gutterRimY, gutterLen / 2]} castShadow>
          <extrudeGeometry args={[capShape, { depth: 0.006, bevelEnabled: false }]} />
          <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
        </mesh>
        <mesh position={[gutterX, gutterRimY, -gutterLen / 2 - 0.006]} castShadow>
          <extrudeGeometry args={[capShape, { depth: 0.006, bevelEnabled: false }]} />
          <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
        </mesh>

        {/* Gutter mounting brackets */}
        {bracketPositions.map((bz, idx) => (
          <group key={`${keyPrefix}-bracket-${idx}`} position={[0, 0, bz]}>
            {/* Fascia standoff strap */}
            <mesh position={[(xFasciaOuter + gutterX - signX * gutterR) / 2, gutterRimY - gutterR * 0.45, 0]}>
              <boxGeometry args={[Math.abs(gutterX - signX * gutterR - xFasciaOuter) + 0.008, 0.012, 0.022]} />
              <meshStandardMaterial color={metal.color} metalness={metal.metalness} roughness={metal.roughness} />
            </mesh>
            {/* Under-trough cradle bar */}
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

            {/* 5. Gable / Rake Edge Flashing (with overlap) */}
            {renderGableFlashing(slopeLength, isFlat)}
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
            {mode === 'solid' && renderGableFlashing(slopeLength, isFlat)}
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

        {/* Eave Drip-Edge & High-Edge Flashing */}
        {renderEaveFlashing('flat-low', 1, halfFlatRoofWidth, yTopRight, true)}
        {renderEaveFlashing('flat-high', -1, halfFlatRoofWidth, yTopLeft, false)}

        {/* Rain Gutter & Downspout along low (right) eave only */}
        {renderGutterRun('flat-low', 1, halfFlatRoofWidth, yTopRight)}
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

        {/* Eave Drip-Edge Flashing on both eaves */}
        {renderEaveFlashing('saddle-right', 1, halfRoofWidth, yTopEave, true)}
        {renderEaveFlashing('saddle-left', -1, halfRoofWidth, yTopEave, true)}

        {/* Rain Gutters & Downspouts on both eaves */}
        {renderGutterRun('saddle-right', 1, halfRoofWidth, yTopEave)}
        {renderGutterRun('saddle-left', -1, halfRoofWidth, yTopEave)}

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

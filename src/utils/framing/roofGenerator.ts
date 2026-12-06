import { ProjectState, RoofConfig, RoofCoversConfig, UIState } from '../../types';
import { FramingMember } from '../framingEngine';
import { getOuterWallThickness, getTotalBuildingWallHeight, isRoofFloorEnabled, resolveRoofCovers } from '../wallGeometry';

export const RAFTER_THICKNESS = 0.04;
export const RAFTER_HEIGHT = 0.14; // 2x6 rafters
export const COLLAR_TIE_HEIGHT = 0.09;
export const DEFAULT_COLLAR_TIE_HEIGHT = 0.6;
export const DEFAULT_ATTIC_WIDTH_RATIO = 0.5;
export const DEFAULT_MONOPITCH_STUD_COUNT = 3;
export const ATTIC_WEB_WIDTH = 0.09;
export const MONOPITCH_WEB_WIDTH = 0.07;

export function getGableOverhang(roof: Pick<RoofConfig, 'overhang' | 'gableOverhang'>): number {
  return roof.gableOverhang !== undefined ? roof.gableOverhang : roof.overhang;
}

interface ClipHalfPlane {
  /** Keep points satisfying a * x + b * y <= c */
  a: number;
  b: number;
  c: number;
}

function clipPolygonByHalfPlanes(
  initialPoly: [number, number][],
  planes: ClipHalfPlane[]
): [number, number][] | null {
  let poly = initialPoly;
  const eps = 1e-6;

  for (const { a, b, c } of planes) {
    if (poly.length < 3) return null;
    const out: [number, number][] = [];
    const evalDist = (p: [number, number]) => a * p[0] + b * p[1] - c;

    for (let i = 0; i < poly.length; i++) {
      const curr = poly[i];
      const next = poly[(i + 1) % poly.length];
      const dCurr = evalDist(curr);
      const dNext = evalDist(next);
      const currIn = dCurr <= eps;
      const nextIn = dNext <= eps;

      if (currIn) out.push(curr);
      if (currIn !== nextIn) {
        const denom = dCurr - dNext;
        if (Math.abs(denom) > 1e-9) {
          const t = dCurr / denom;
          out.push([curr[0] + t * (next[0] - curr[0]), curr[1] + t * (next[1] - curr[1])]);
        }
      }
    }
    poly = out;
  }

  // Deduplicate near-identical consecutive vertices
  const cleaned: [number, number][] = [];
  for (const pt of poly) {
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 1e-4) {
      cleaned.push(pt);
    }
  }
  if (
    cleaned.length > 1 &&
    Math.hypot(cleaned[0][0] - cleaned[cleaned.length - 1][0], cleaned[0][1] - cleaned[cleaned.length - 1][1]) <= 1e-4
  ) {
    cleaned.pop();
  }

  return cleaned.length >= 3 ? cleaned : null;
}

/**
 * Builds a miter-cut diagonal brace plank running along the line from (ax, ay) to (bx, by)
 * with plank width `webWidth`, clipped cleanly against the exact bounding half-planes of
 * the vertical stud(s), floor, and sloped rafter so every joint sits 100% flush without
 * corner gaps or protruding tips.
 */
function buildMiteredDiagonal(
  id: string,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  z: number,
  webWidth: number,
  thickness: number,
  clipPlanes: ClipHalfPlane[]
): FramingMember | null {
  const dx = bx - ax;
  const dy = by - ay;
  const rawLen = Math.hypot(dx, dy);
  if (rawLen < 0.06) return null;

  const ux = dx / rawLen;
  const uy = dy / rawLen;
  const nx = -uy;
  const ny = ux;
  const halfW = webWidth / 2;
  const pad = webWidth * 2 + 0.2;

  // Un-cut plank strip extending past both endpoints before miter clipping
  const x0 = ax - ux * pad;
  const y0 = ay - uy * pad;
  const x1 = bx + ux * pad;
  const y1 = by + uy * pad;

  const rawRect: [number, number][] = [
    [x0 - nx * halfW, y0 - ny * halfW],
    [x1 - nx * halfW, y1 - ny * halfW],
    [x1 + nx * halfW, y1 + ny * halfW],
    [x0 + nx * halfW, y0 + ny * halfW],
  ];

  const clipped = clipPolygonByHalfPlanes(rawRect, clipPlanes);
  if (!clipped) return null;

  // Compute exact plank bounds along the plank axis (ux, uy) for center position & BOM length
  let minU = Infinity;
  let maxU = -Infinity;
  for (const [wx, wy] of clipped) {
    const u = (wx - ax) * ux + (wy - ay) * uy;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
  }

  const finalLen = maxU - minU;
  if (finalLen < 0.08) return null;

  const midU = (minU + maxU) / 2;
  const posX = ax + ux * midU;
  const posY = ay + uy * midU;
  const angle = Math.atan2(dy, dx);
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);

  // Transform clipped world polygon into plank-local XY coordinates centered at (posX, posY)
  const profilePoints: [number, number][] = clipped.map(([wx, wy]) => {
    const rx = wx - posX;
    const ry = wy - posY;
    return [rx * cosA + ry * sinA, -rx * sinA + ry * cosA];
  });

  return {
    id,
    group: 'roof',
    type: 'joist',
    position: [posX, posY, z],
    rotation: [0, 0, angle],
    size: [finalLen, webWidth, thickness],
    profilePoints,
  };
}

export interface CollarTieSpec {
  heightAbovePlate: number;
  maxValidHeight: number;
  minValidHeight: number;
  collarWidth: number;
}

/**
 * Computes physically valid collar tie height and span for a saddle roof.
 * The collar tie spans across both sloped rafters up to just inside the rafter top plane
 * (providing full side-face bearing for nailing/bolting without protruding through the roof).
 * Returns null if the roof pitch is too low to fit a collar tie inside the attic triangle.
 */
export function computeCollarTieSpec(
  halfGableWidth: number,
  angleRad: number,
  requestedHeight: number = DEFAULT_COLLAR_TIE_HEIGHT,
  rafterHeight: number = RAFTER_HEIGHT,
  ridgeThickness: number = RAFTER_THICKNESS
): CollarTieSpec | null {
  if (angleRad <= 0.001) return null;

  const tanA = Math.tan(angleRad);
  const cosA = Math.cos(angleRad);
  const rafterVerticalDepth = rafterHeight / cosA;
  const minValidHeight = COLLAR_TIE_HEIGHT / 2;
  const ridgeBottomY = (halfGableWidth - ridgeThickness / 2) * tanA;
  const maxValidHeight = ridgeBottomY - COLLAR_TIE_HEIGHT / 2;

  if (maxValidHeight < minValidHeight) {
    return null;
  }

  const clampedHeight = Math.max(minValidHeight, Math.min(maxValidHeight, requestedHeight));
  const tieTopY = clampedHeight + COLLAR_TIE_HEIGHT / 2;

  // Exact horizontal coordinate where tie top edge meets the rafter top plane
  const xAtRafterTop = halfGableWidth + (rafterVerticalDepth - tieTopY) / tanA;
  const safetyInset = 0.01;
  const halfSpan = Math.min(halfGableWidth, xAtRafterTop - safetyInset);

  if (halfSpan <= ridgeThickness / 2 + 0.05) {
    return null;
  }

  return {
    heightAbovePlate: clampedHeight,
    maxValidHeight,
    minValidHeight,
    collarWidth: halfSpan * 2,
  };
}

export interface ShingleRowPlacement {
  rowIndex: number;
  centerX: number;
  centerY: number;
  lengthAlongSlope: number;
  tiltAngle: number;
}

export const SHINGLE_THICKNESS = 0.005;
export const GUTTER_SHOE_Y = 0.16;

export interface RoofEnvelopeMetrics {
  topElevation: number;
  roofDepth: number;
  roofLayerHeight: number;
  halfGableWidth: number;
  eaveHalfWidth: number;
  slopeLength: number;
  /** World X/Y origin of the flat-roof slope assembly (left high plumb cut) */
  flatPosX: number;
  flatPosY: number;
  /** World Y of the saddle-roof ridge rafter seat (slope assembly origin) */
  saddleRidgeY: number;
  /** World Y of the saddle-roof ridge cap apex */
  ridgeApexY: number;
  fasciaOutOffset: number;
  /** Outer X extent including fascia (symmetric ±outerEaveX) */
  outerEaveX: number;
  /** Top of sheathing at right (low) eave */
  yTopRight: number;
  /** Top of sheathing at left (high on flat, symmetric eave on saddle) */
  yTopLeft: number;
  /** Bottom of eave fascia / rafter at right eave */
  yBottomRight: number;
  /** Bottom of eave fascia / rafter at left eave */
  yBottomLeft: number;
  /** Shingle base height above rafter bottom (identical in solid & sheathing) */
  shingleBaseHeight: number;
  /** Half-round gutter trough radius */
  gutterR: number;
  /** Gutter center X on right eave (symmetric -X on left eave for saddle) */
  gutterX: number;
  /** Gutter top rim Y on right eave */
  gutterRimY: number;
  gutterRimYRight: number;
  gutterRimYLeft: number;
  /** Gutter trough bottom Y on right/left eaves */
  gutterBottomYRight: number;
  gutterBottomYLeft: number;
  /** Downspout discharge shoe height above grade (Y=0) */
  gutterShoeY: number;
}

export interface RoofFasciaPlacement {
  key: string;
  position: [number, number, number];
  size: [number, number, number];
}

export interface RoofGutterRunPlacement {
  key: string;
  signX: -1 | 1;
  xFasciaOuter: number;
  gutterX: number;
  gutterRimY: number;
  gutterBottomY: number;
  gutterR: number;
  gutterLen: number;
  yTopEave: number;
}

export interface RoofExteriorPlacement {
  fasciaBoards: RoofFasciaPlacement[];
  gutterRuns: RoofGutterRunPlacement[];
}

/**
 * Single source of truth for roof dimensions, fascia bounds, shingle height, and rain gutter
 * placement so `solid` and `sheathing` views share identical geometry without shifting.
 */
export function computeRoofEnvelope(
  state: Pick<ProjectState, 'dimensions' | 'floors' | 'roof' | 'topCover' | 'roofCovers' | 'structuralConfig'> &
    Partial<Pick<ProjectState, 'wallLayers'>>
): RoofEnvelopeMetrics {
  const { width, depth } = state.dimensions;
  const { overhang: eaveOverhang, inclination, type } = state.roof;
  const gableOverhang = getGableOverhang(state.roof);
  const angleRad = (inclination * Math.PI) / 180;
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  const tanA = Math.tan(angleRad);

  const wallThickness = getOuterWallThickness(state);
  const roofCovers = resolveRoofCovers(state.roofCovers);
  const sheetT = state.topCover.sheetingMaterial !== 'none' ? (state.topCover.sheetingThickness || 0.015) : 0;
  const roofLayerHeight = RAFTER_HEIGHT + sheetT;
  const roofDepth = depth + gableOverhang * 2;
  const halfGableWidth = width / 2 + wallThickness * 0.5;
  const topElevation = getTotalBuildingWallHeight(state.floors, state.dimensions, state.structuralConfig);
  const saddleRidgeY = topElevation + halfGableWidth * tanA;
  const ridgeApexY = saddleRidgeY + (roofLayerHeight + SHINGLE_THICKNESS * 1.4 + 0.006) / cosA;

  let slopeLength: number;
  let eaveHalfWidth: number;
  let flatPosX: number;
  let flatPosY: number;
  let yTopLeft: number;
  let yTopRight: number;

  if (type === 'flat') {
    slopeLength = (width + wallThickness) / cosA + eaveOverhang * 2;
    eaveHalfWidth = (slopeLength / 2) * cosA;
    flatPosX = -eaveHalfWidth;
    flatPosY = topElevation + halfGableWidth * tanA + (slopeLength / 2) * sinA;
    yTopLeft = flatPosY + roofLayerHeight / cosA;
    yTopRight = flatPosY - slopeLength * sinA + roofLayerHeight / cosA;
  } else {
    eaveHalfWidth = halfGableWidth + eaveOverhang;
    slopeLength = eaveHalfWidth / cosA;
    flatPosX = -eaveHalfWidth;
    flatPosY = saddleRidgeY;
    const yTopEave = topElevation - eaveOverhang * tanA + roofLayerHeight / cosA;
    yTopLeft = yTopEave;
    yTopRight = yTopEave;
  }

  const fasciaOutOffset = roofCovers.fasciaMaterial !== 'none' ? roofCovers.fasciaThickness + 0.002 : 0;
  const outerEaveX = eaveHalfWidth + fasciaOutOffset;
  const fasciaDrop =
    roofCovers.fasciaMaterial !== 'none'
      ? Math.max(roofLayerHeight / cosA, roofCovers.fasciaHeight + 0.001)
      : roofLayerHeight / cosA;
  const yBottomRight = yTopRight - fasciaDrop;
  const yBottomLeft = yTopLeft - fasciaDrop;

  const gutterR = Math.max(0.04, roofCovers.gutterDiameter / 2);
  const gutterX = outerEaveX + gutterR + 0.014;
  const gutterRimYRight = yTopRight - 0.032;
  const gutterRimYLeft = yTopLeft - 0.032;
  const gutterBottomYRight = gutterRimYRight - gutterR;
  const gutterBottomYLeft = gutterRimYLeft - gutterR;

  return {
    topElevation,
    roofDepth,
    roofLayerHeight,
    halfGableWidth,
    eaveHalfWidth,
    slopeLength,
    flatPosX,
    flatPosY,
    saddleRidgeY,
    ridgeApexY,
    fasciaOutOffset,
    outerEaveX,
    yTopRight,
    yTopLeft,
    yBottomRight,
    yBottomLeft,
    shingleBaseHeight: roofLayerHeight + 0.003,
    gutterR,
    gutterX,
    gutterRimY: gutterRimYRight,
    gutterRimYRight,
    gutterRimYLeft,
    gutterBottomYRight,
    gutterBottomYLeft,
    gutterShoeY: GUTTER_SHOE_Y,
  };
}

/**
 * Pure placement spec for fascia boards and rain gutters consumed directly by RoofRenderer.
 * Returns identical coordinates for `solid` and `sheathing` modes and empty arrays otherwise.
 */
export function computeRoofExteriorPlacement(
  envelope: RoofEnvelopeMetrics,
  rawRoofCovers: Partial<RoofCoversConfig> | undefined,
  roofType: RoofConfig['type'],
  mode: UIState['seeThroughMode']
): RoofExteriorPlacement {
  if (mode !== 'solid' && mode !== 'sheathing') {
    return { fasciaBoards: [], gutterRuns: [] };
  }
  const roofCovers = resolveRoofCovers(rawRoofCovers);

  const fasciaBoards: RoofFasciaPlacement[] = [];
  if (roofCovers.fasciaMaterial !== 'none') {
    const fasciaX = envelope.eaveHalfWidth + roofCovers.fasciaThickness / 2 + 0.002;
    const fasciaSize: [number, number, number] = [
      roofCovers.fasciaThickness,
      roofCovers.fasciaHeight,
      envelope.roofDepth + 0.006,
    ];
    fasciaBoards.push(
      {
        key: roofType === 'flat' ? 'flat-low-fascia' : 'saddle-right-fascia',
        position: [fasciaX, envelope.yTopRight - roofCovers.fasciaHeight / 2 - 0.001, 0],
        size: fasciaSize,
      },
      {
        key: roofType === 'flat' ? 'flat-high-fascia' : 'saddle-left-fascia',
        position: [-fasciaX, envelope.yTopLeft - roofCovers.fasciaHeight / 2 - 0.001, 0],
        size: fasciaSize,
      }
    );
  }

  const gutterRuns: RoofGutterRunPlacement[] = [];
  if (roofCovers.gutterMaterial !== 'none') {
    const gutterLen = envelope.roofDepth + 0.012;
    gutterRuns.push({
      key: roofType === 'flat' ? 'flat-low' : 'saddle-right',
      signX: 1,
      xFasciaOuter: envelope.outerEaveX,
      gutterX: envelope.gutterX,
      gutterRimY: envelope.gutterRimYRight,
      gutterBottomY: envelope.gutterBottomYRight,
      gutterR: envelope.gutterR,
      gutterLen,
      yTopEave: envelope.yTopRight,
    });
    if (roofType === 'saddle') {
      gutterRuns.push({
        key: 'saddle-left',
        signX: -1,
        xFasciaOuter: -envelope.outerEaveX,
        gutterX: -envelope.gutterX,
        gutterRimY: envelope.gutterRimYLeft,
        gutterBottomY: envelope.gutterBottomYLeft,
        gutterR: envelope.gutterR,
        gutterLen,
        yTopEave: envelope.yTopLeft,
      });
    }
  }

  return { fasciaBoards, gutterRuns };
}

export function computeShingleRows(
  slopeLength: number,
  baseHeight: number,
  angleRad: number,
  pieceHeight: number,
  exposureHeight: number,
  isFlatPlates: boolean
): ShingleRowPlacement[] {
  if (slopeLength <= 0.01 || exposureHeight <= 0.001 || pieceHeight <= 0.001) {
    return [];
  }

  const tanA = Math.tan(angleRad);
  const tiltAngle = isFlatPlates ? 0 : 0.015;
  const rows: ShingleRowPlacement[] = [];

  // Maximum downhill local X at the eave plumb cut so no corner overhangs past the roof eave
  const eaveTopY = baseHeight + SHINGLE_THICKNESS + pieceHeight * Math.sin(tiltAngle);
  const xMaxEave = slopeLength - eaveTopY * tanA;

  // Minimum uphill local X at the ridge plumb cut so bottom-uphill corner never crosses X_world = 0
  const maxRows = Math.ceil(slopeLength / exposureHeight) + 2;

  for (let r = 0; r < maxRows; r++) {
    const rowBottom = xMaxEave - r * exposureHeight;
    // Bounded alternating 0.5mm stagger prevents Z-fighting without drifting away from the roof slope
    const baseRowY = baseHeight + (r % 2) * 0.0005;
    const xMinRidge = -baseRowY * tanA;

    if (rowBottom <= xMinRidge + 0.005) break;

    const rowTop = Math.max(xMinRidge, rowBottom - pieceHeight);
    const actualH = rowBottom - rowTop;
    if (actualH <= 0.005) break;

    const halfLift = (actualH / 2) * Math.sin(tiltAngle);
    const centerY = baseRowY + SHINGLE_THICKNESS / 2 + halfLift;

    // Re-check ridge bound at the exact uphill-bottom corner after accounting for tilt
    const uphillBottomY = centerY - halfLift - (SHINGLE_THICKNESS / 2) * Math.cos(tiltAngle);
    const exactXMinRidge = -uphillBottomY * tanA;
    const clampedTop = Math.max(exactXMinRidge, rowTop);
    const finalH = rowBottom - clampedTop;
    if (finalH <= 0.005) break;

    rows.push({
      rowIndex: r,
      centerX: (clampedTop + rowBottom) / 2,
      centerY: baseRowY + SHINGLE_THICKNESS / 2 + (finalH / 2) * Math.sin(tiltAngle),
      lengthAlongSlope: finalH,
      tiltAngle,
    });

    if (clampedTop <= exactXMinRidge + 0.001) break;
  }

  return rows;
}

export function generateRoof(state: ProjectState): FramingMember[] {
  const members: Omit<FramingMember, 'group'>[] = [];
  const { width, depth } = state.dimensions;
  const lumberThickness = RAFTER_THICKNESS;

  const topElevation = getTotalBuildingWallHeight(state.floors, state.dimensions, state.structuralConfig);
  const { overhang: eaveOverhang, inclination, type } = state.roof;
  const gableOverhang = getGableOverhang(state.roof);
  const hasRoofFloor = isRoofFloorEnabled(state.roof);
  const angleRad = (inclination * Math.PI) / 180;
  const tanA = Math.tan(angleRad);
  const cosA = Math.cos(angleRad);

  const wallThickness = getOuterWallThickness(state);
  const halfGableWidth = width / 2 + wallThickness * 0.5;
  const roofCovers = state.roofCovers || { gableMaterial: 'none', gableThickness: 0.02 };
  const gableThickness = roofCovers.gableMaterial !== 'none' ? roofCovers.gableThickness : 0;

  const rafterThickness = RAFTER_THICKNESS;
  const rafterHeight = RAFTER_HEIGHT;

  // Determine spacing based on sheeting material
  let spacing = 0.625;
  const sheeting = state.topCover?.sheetingMaterial || 'osb_1250';
  if (sheeting === 'plywood') {
    spacing = 0.61; // 610mm
  }

  // Rafter Z-positions: fly rafters at gable overhang ends, wall rafters, and internal rafters
  const backFlyZ = -depth / 2 - gableOverhang + gableThickness + rafterThickness / 2;
  const backWallZ = -depth / 2;
  const frontWallZ = depth / 2;
  const frontFlyZ = depth / 2 + gableOverhang - gableThickness - rafterThickness / 2;

  // OSB boards start at the back edge of the roof sheathing
  const sheathingStartZ = -depth / 2 - gableOverhang;
  const internalZs: number[] = [];

  // Place internal rafters at exact spacing intervals starting from sheathingStartZ
  // Strictly inside the walls so they do not conflict with wall rafters
  let currentZ = sheathingStartZ + spacing;
  while (currentZ < depth / 2 - 0.05) {
    if (currentZ > -depth / 2 + 0.05) {
      internalZs.push(currentZ);
    }
    currentZ += spacing;
  }

  const rafterZs: number[] = [];
  if (gableOverhang > 0.01) {
    rafterZs.push(backFlyZ);
  }
  rafterZs.push(backWallZ);
  rafterZs.push(...internalZs);
  rafterZs.push(frontWallZ);
  if (gableOverhang > 0.01) {
    rafterZs.push(frontFlyZ);
  }

  const mainRafterZs = [backWallZ, ...internalZs, frontWallZ];

  // Helper to emit gable overhang lookout blocking bays (between gable wall rafter and fly rafter)
  const overhangBays: { key: string; centerZ: number; lenZ: number }[] = [];
  if (gableOverhang > 0.01) {
    const backLen = (backWallZ - rafterThickness / 2) - (backFlyZ + rafterThickness / 2);
    if (backLen > 0.015) {
      overhangBays.push({
        key: 'back',
        centerZ: (backFlyZ + rafterThickness / 2 + backWallZ - rafterThickness / 2) / 2,
        lenZ: backLen,
      });
    }
    const frontLen = (frontFlyZ - rafterThickness / 2) - (frontWallZ + rafterThickness / 2);
    if (frontLen > 0.015) {
      overhangBays.push({
        key: 'front',
        centerZ: (frontWallZ + rafterThickness / 2 + frontFlyZ - rafterThickness / 2) / 2,
        lenZ: frontLen,
      });
    }
  }

  if (type === 'flat') {
    // Flat roof joists/rafters sloping along inclination (high at -X left, low at +X right)
    const rafterLength = (width + wallThickness) / cosA + eaveOverhang * 2;
    const halfFlatRoofW = (rafterLength / 2) * cosA;
    const flatStyle = state.roof.flatStyle ?? 'empty';

    rafterZs.forEach((rz, idx) => {
      members.push({
        id: `roof-rafter-flat-${idx}`,
        type: 'rafter',
        position: [
          0,
          topElevation + halfGableWidth * tanA + (rafterHeight / 2) / cosA,
          rz,
        ],
        rotation: [0, 0, -angleRad],
        size: [rafterLength, rafterHeight, rafterThickness],
      });

      // Monopitch truss web (vertical studs + opposite-slope diagonals between consecutive studs)
      const isInternal = rz > backWallZ && rz < frontWallZ;
      if (isInternal && flatStyle === 'monopitch' && angleRad > 0.005) {
        const webZ = rz + rafterThickness;
        const webW = MONOPITCH_WEB_WIDTH;
        const studCount = Math.max(
          1,
          Math.min(8, Math.round(state.roof.monopitchStudCount ?? DEFAULT_MONOPITCH_STUD_COUNT))
        );

        let studBaseY = topElevation;
        if (!hasRoofFloor) {
          // Include bottom chord tie beam so monopitch truss never floats when attic floor is disabled
          const chordSpan = Math.max(0.2, halfGableWidth * 2 - 0.1);
          members.push({
            id: `roof-monopitch-chord-${idx}`,
            type: 'joist',
            position: [0, topElevation + webW / 2, webZ],
            rotation: [0, 0, 0],
            size: [chordSpan, webW, rafterThickness],
          });
          studBaseY = topElevation + webW;
        }

        const yRafterBotAt = (x: number) => topElevation + (halfGableWidth - x) * tanA;
        const yRafterTopAt = (x: number) => yRafterBotAt(x) + rafterHeight / cosA;

        const studs: { x: number; topY: number }[] = [];
        for (let k = 0; k < studCount; k++) {
          const sx = -halfGableWidth + ((k + 1) / (studCount + 1)) * (halfGableWidth * 2);
          const rafterTopRight = yRafterTopAt(sx + webW / 2);
          const studTopY = Math.min(rafterTopRight - 0.01, yRafterBotAt(sx) + (rafterHeight * 0.4) / cosA);
          const studH = studTopY - studBaseY;
          if (studH > 0.04) {
            members.push({
              id: `roof-monopitch-stud-${idx}-${k}`,
              type: 'stud',
              position: [sx, studBaseY + studH / 2, webZ],
              rotation: [0, 0, 0],
              size: [webW, studH, rafterThickness],
            });
            studs.push({ x: sx, topY: studTopY });
          }
        }

        // One miter-cut diagonal between each two consecutive studs: opposite slope to roof (bottom of left stud -> top of right stud)
        // Lower edge starts at (leftFaceX, studBaseY) and upper edge finishes at (rightFaceX, rightTopMax) so each end is ONE clean straight cut!
        const flatRafterTopPlane: ClipHalfPlane = {
          a: tanA,
          b: 1,
          c: topElevation + halfGableWidth * tanA + rafterHeight / cosA - 0.01,
        };
        for (let k = 0; k < studs.length - 1; k++) {
          const leftS = studs[k];
          const rightS = studs[k + 1];
          const leftFaceX = leftS.x + webW / 2;
          const rightFaceX = rightS.x - webW / 2;
          const spanX = rightFaceX - leftFaceX;
          if (spanX < 0.08) continue;

          // Reach deep into the rafter side face (up to 1cm below roof top plane)
          const rightTopMax = Math.min(
            yRafterTopAt(rightFaceX) - 0.01,
            yRafterBotAt(rightFaceX) + (rafterHeight * 0.9) / cosA
          );
          // Solve centerline endpoints so lower edge starts at (leftFaceX, studBaseY) and upper edge ends at (rightFaceX, rightTopMax)
          let halfVert = webW / 2;
          for (let iter = 0; iter < 5; iter++) {
            const dyC = Math.max(0.02, (rightTopMax - halfVert) - (studBaseY + halfVert));
            const cosB = spanX / Math.hypot(spanX, dyC);
            halfVert = (webW / 2) / Math.max(0.25, cosB);
          }
          const ayCenter = studBaseY + halfVert;
          const byCenter = Math.max(ayCenter + 0.02, rightTopMax - halfVert);

          const diag = buildMiteredDiagonal(
            `roof-monopitch-diag-${idx}-${k}`,
            leftFaceX,
            ayCenter,
            rightFaceX,
            byCenter,
            webZ,
            webW,
            rafterThickness,
            [
              { a: 0, b: -1, c: -studBaseY },     // y >= studBaseY (safety bound; lower edge meets at left corner)
              { a: -1, b: 0, c: -leftFaceX },     // x >= leftFaceX (single straight miter cut on left stud)
              { a: 1, b: 0, c: rightFaceX },      // x <= rightFaceX (single straight miter cut on right stud)
              flatRafterTopPlane,                 // y <= rafter top - 1cm (deep rafter overlap, never protrudes)
            ]
          );
          if (diag) members.push(diag);
        }
      }
    });

    // Gable overhang ladder lookouts (between wall rafter and fly rafter at front & back)
    if (overhangBays.length > 0) {
      const xMin = -halfFlatRoofW + 0.15;
      const xMax = halfFlatRoofW - 0.15;
      const lookoutCount = Math.max(2, Math.ceil((xMax - xMin) / 0.6) + 1);
      overhangBays.forEach((bay) => {
        for (let i = 0; i < lookoutCount; i++) {
          const t = lookoutCount === 1 ? 0.5 : i / (lookoutCount - 1);
          const lx = xMin + t * (xMax - xMin);
          const ly = topElevation + (halfGableWidth - lx) * tanA + (rafterHeight / 2) / cosA;
          members.push({
            id: `roof-blocking-overhang-flat-${bay.key}-${i}`,
            type: 'joist',
            position: [lx, ly, bay.centerZ],
            rotation: [0, 0, -angleRad],
            size: [rafterThickness, rafterHeight, bay.lenZ],
          });
        }
      });
    }

    // Wall-line eave rafter blocking between main rafters over left & right walls
    for (let i = 0; i < mainRafterZs.length - 1; i++) {
      const bayLen = (mainRafterZs[i + 1] - rafterThickness / 2) - (mainRafterZs[i] + rafterThickness / 2);
      if (bayLen <= 0.015) continue;
      const bayCenterZ = (mainRafterZs[i] + mainRafterZs[i + 1]) / 2;
      for (const side of [{ key: 'left', x: -width / 2 }, { key: 'right', x: width / 2 }]) {
        const ly = topElevation + (halfGableWidth - side.x) * tanA + (rafterHeight / 2) / cosA;
        members.push({
          id: `roof-blocking-eave-flat-${side.key}-${i}`,
          type: 'joist',
          position: [side.x, ly, bayCenterZ],
          rotation: [0, 0, -angleRad],
          size: [rafterThickness, rafterHeight, bayLen],
        });
      }
    }
  } else {
    // Ridge beam along the Z center line (terminating inside gable boards)
    const ridgeLength = depth + gableOverhang * 2 - gableThickness * 2;
    const ridgeHeight = 0.18; // 2x8 ridge beam

    members.push({
      id: `roof-ridge-beam`,
      type: 'ridge',
      position: [0, topElevation + halfGableWidth * tanA + ridgeHeight / 2, 0],
      rotation: [0, 0, 0],
      size: [lumberThickness, ridgeHeight, ridgeLength],
    });

    const ridgeThickness = lumberThickness;
    const halfRoofWidth = halfGableWidth + eaveOverhang;
    const horizontalSpan = halfRoofWidth - ridgeThickness / 2;
    const slopeLength = horizontalSpan / cosA;
    const saddleStyle = state.roof.saddleStyle ?? 'collar_tie';

    const collarSpec = computeCollarTieSpec(
      halfGableWidth,
      angleRad,
      state.roof.collarTieHeight ?? DEFAULT_COLLAR_TIE_HEIGHT,
      rafterHeight,
      ridgeThickness
    );

    const atticRatio = Math.max(0.25, Math.min(0.75, state.roof.atticWidthRatio ?? DEFAULT_ATTIC_WIDTH_RATIO));
    const atticStudX = Math.max(0.25, Math.min(halfGableWidth - 0.15, halfGableWidth * atticRatio));
    const ySaddleRafterBotAt = (absX: number) => topElevation + (halfGableWidth - absX) * tanA;
    const ySaddleRafterTopAt = (absX: number) => ySaddleRafterBotAt(absX) + rafterHeight / cosA;

    rafterZs.forEach((rz, idx) => {
      // Right slope rafters
      const rightX = ridgeThickness / 2 + horizontalSpan / 2;
      const rightY = topElevation + (halfGableWidth - rightX) * tanA + (rafterHeight / 2) / cosA;
      members.push({
        id: `roof-rafter-saddle-right-${idx}`,
        type: 'rafter',
        position: [rightX, rightY, rz],
        rotation: [0, 0, -angleRad],
        size: [slopeLength, rafterHeight, rafterThickness],
      });

      // Left slope rafters
      const leftX = -rightX;
      const leftY = rightY;
      members.push({
        id: `roof-rafter-saddle-left-${idx}`,
        type: 'rafter',
        position: [leftX, leftY, rz],
        rotation: [0, 0, angleRad],
        size: [slopeLength, rafterHeight, rafterThickness],
      });

      // Internal rafter truss/tie framing
      const isInternal = rz > backWallZ && rz < frontWallZ;
      if (!isInternal) return;

      const webZ = rz + rafterThickness;

      if (saddleStyle === 'collar_tie') {
        if (collarSpec) {
          const collarY = topElevation + collarSpec.heightAbovePlate;
          members.push({
            id: `roof-collar-tie-${idx}`,
            type: 'joist',
            position: [0, collarY, webZ],
            rotation: [0, 0, 0],
            size: [collarSpec.collarWidth, COLLAR_TIE_HEIGHT, rafterThickness],
          });
        }
      } else if (saddleStyle === 'attic' || saddleStyle === 'sturdy_attic') {
        let studBaseY = topElevation;
        if (!hasRoofFloor) {
          // Self-contained attic truss bottom tie chord when no attic floor slab is present
          const chordSpan = Math.max(0.2, halfGableWidth * 2 - 0.1);
          members.push({
            id: `roof-attic-chord-${idx}`,
            type: 'joist',
            position: [0, topElevation + ATTIC_WEB_WIDTH / 2, webZ],
            rotation: [0, 0, 0],
            size: [chordSpan, ATTIC_WEB_WIDTH, rafterThickness],
          });
          studBaseY = topElevation + ATTIC_WEB_WIDTH;
        }

        // Horizontal attic ceiling joist (collar tie) above the attic room
        let ceilingBottomY = Infinity;
        if (collarSpec) {
          const collarY = topElevation + collarSpec.heightAbovePlate;
          ceilingBottomY = collarY - COLLAR_TIE_HEIGHT / 2;
          members.push({
            id: `roof-collar-tie-${idx}`,
            type: 'joist',
            position: [0, collarY, webZ],
            rotation: [0, 0, 0],
            size: [collarSpec.collarWidth, COLLAR_TIE_HEIGHT, rafterThickness],
          });
        }

        // Two symmetric vertical knee-wall studs forming the rectangular attic space in the middle
        const xOuter = atticStudX + ATTIC_WEB_WIDTH / 2;
        const maxStudTopByRafter = Math.min(
          ySaddleRafterTopAt(xOuter) - 0.01,
          ySaddleRafterBotAt(atticStudX) + (rafterHeight * 0.45) / cosA
        );
        const studTopY = Math.min(maxStudTopByRafter, ceilingBottomY);
        const studH = studTopY - studBaseY;

        if (studH > 0.05) {
          for (const side of [{ key: 'left', sign: -1 }, { key: 'right', sign: 1 }]) {
            members.push({
              id: `roof-attic-stud-${side.key}-${idx}`,
              type: 'stud',
              position: [side.sign * atticStudX, studBaseY + studH / 2, webZ],
              rotation: [0, 0, 0],
              size: [ATTIC_WEB_WIDTH, studH, rafterThickness],
            });

            // Sturdy attic: single-cut mitered diagonal brace starting flush on the vertical stud (1 cut only!)
            // and lapping deep into the outer rafter (up to 1cm below roof sheathing without protruding)
            if (saddleStyle === 'sturdy_attic') {
              const studOuterX = side.sign * (atticStudX + ATTIC_WEB_WIDTH / 2);
              const xMid = (atticStudX + halfGableWidth) / 2;
              const bx = side.sign * xMid;
              const targetTopY = ySaddleRafterTopAt(xMid) - 0.01;
              const spanX = Math.abs(bx - studOuterX);

              // Shift start centerline UP by halfW / cos(β) so the lower edge starts right at (studOuterX, studBaseY)
              // -> entire bottom end is ONE clean straight miter cut against the vertical stud (no second floor cut!)
              let halfVert = ATTIC_WEB_WIDTH / 2;
              for (let iter = 0; iter < 5; iter++) {
                const dyC = Math.max(0.02, targetTopY - (studBaseY + halfVert));
                const cosB = spanX / Math.hypot(spanX, dyC);
                halfVert = (ATTIC_WEB_WIDTH / 2) / Math.max(0.25, cosB);
              }
              const ayCenter = studBaseY + halfVert;

              // Full-depth rafter overlap plane (1cm inside roof top surface so it sits deep in the rafter without protruding)
              const rafterLapPlane: ClipHalfPlane = {
                a: side.sign * tanA,
                b: 1,
                c: topElevation + halfGableWidth * tanA + rafterHeight / cosA - 0.01,
              };
              const studFacePlane: ClipHalfPlane =
                side.sign > 0
                  ? { a: -1, b: 0, c: -studOuterX } // x >= studOuterX (single straight miter cut against right stud)
                  : { a: 1, b: 0, c: studOuterX };  // x <= studOuterX (single straight miter cut against left stud)
              const eaveBoundPlane: ClipHalfPlane =
                side.sign > 0
                  ? { a: 1, b: 0, c: halfGableWidth }   // x <= +halfGableWidth
                  : { a: -1, b: 0, c: halfGableWidth }; // -x <= +halfGableWidth (i.e. x >= -halfGableWidth)
              const diag = buildMiteredDiagonal(
                `roof-attic-diag-${side.key}-${idx}`,
                studOuterX,
                ayCenter,
                bx,
                targetTopY,
                webZ,
                ATTIC_WEB_WIDTH,
                rafterThickness,
                [
                  { a: 0, b: -1, c: -studBaseY }, // safety floor bound (touched only at bottom corner)
                  studFacePlane,                   // single straight miter cut flush against vertical stud
                  eaveBoundPlane,                  // never exceeds outer wall
                  rafterLapPlane,                  // deep rafter cut flush 1cm below roof top plane
                ]
              );
              if (diag) members.push(diag);
            }
          }
        }
      }
    });

    // Gable overhang ladder lookouts (between gable wall rafter and fly rafter on both slopes)
    if (overhangBays.length > 0) {
      const xMin = ridgeThickness / 2 + 0.15;
      const xMax = halfRoofWidth - 0.15;
      const lookoutCount = Math.max(2, Math.ceil((xMax - xMin) / 0.6) + 1);
      overhangBays.forEach((bay) => {
        for (let i = 0; i < lookoutCount; i++) {
          const t = lookoutCount === 1 ? 0.5 : i / (lookoutCount - 1);
          const lx = xMin + t * (xMax - xMin);
          const ly = topElevation + (halfGableWidth - lx) * tanA + (rafterHeight / 2) / cosA;
          members.push({
            id: `roof-blocking-overhang-right-${bay.key}-${i}`,
            type: 'joist',
            position: [lx, ly, bay.centerZ],
            rotation: [0, 0, -angleRad],
            size: [rafterThickness, rafterHeight, bay.lenZ],
          });
          members.push({
            id: `roof-blocking-overhang-left-${bay.key}-${i}`,
            type: 'joist',
            position: [-lx, ly, bay.centerZ],
            rotation: [0, 0, angleRad],
            size: [rafterThickness, rafterHeight, bay.lenZ],
          });
        }
      });
    }

    // Wall-line eave rafter blocking between main rafters over left & right walls
    for (let i = 0; i < mainRafterZs.length - 1; i++) {
      const bayLen = (mainRafterZs[i + 1] - rafterThickness / 2) - (mainRafterZs[i] + rafterThickness / 2);
      if (bayLen <= 0.015) continue;
      const bayCenterZ = (mainRafterZs[i] + mainRafterZs[i + 1]) / 2;
      const xWall = width / 2;
      const ly = topElevation + (halfGableWidth - xWall) * tanA + (rafterHeight / 2) / cosA;
      members.push({
        id: `roof-blocking-eave-right-${i}`,
        type: 'joist',
        position: [xWall, ly, bayCenterZ],
        rotation: [0, 0, -angleRad],
        size: [rafterThickness, rafterHeight, bayLen],
      });
      members.push({
        id: `roof-blocking-eave-left-${i}`,
        type: 'joist',
        position: [-xWall, ly, bayCenterZ],
        rotation: [0, 0, angleRad],
        size: [rafterThickness, rafterHeight, bayLen],
      });
    }
  }

  return members.map((m) => ({ ...m, group: 'roof' as const }));
}

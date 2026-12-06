import { ProjectState, RoofConfig } from '../../types';
import { FramingMember } from '../framingEngine';

export const RAFTER_THICKNESS = 0.04;
export const RAFTER_HEIGHT = 0.14; // 2x6 rafters
export const COLLAR_TIE_HEIGHT = 0.09;
export const DEFAULT_COLLAR_TIE_HEIGHT = 0.6;

export function getGableOverhang(roof: Pick<RoofConfig, 'overhang' | 'gableOverhang'>): number {
  return roof.gableOverhang !== undefined ? roof.gableOverhang : roof.overhang;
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

/**
 * Computes shingle/tile/plate row placements along a roof slope in slope-local coordinates
 * so that:
 * 1) The bottom-most row sits flush with the eave plumb cut (never overhanging past the roof).
 * 2) The top-most row is clipped flush at the ridge/high-end plumb cut (never crossing X=0 to form an 'X').
 */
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
  const eaveTopY = baseHeight + SHINGLE_THICKNESS + (pieceHeight / 2) * Math.sin(tiltAngle);
  const xMaxEave = slopeLength - eaveTopY * tanA;

  // Minimum uphill local X at the ridge plumb cut so bottom-uphill corner never crosses X_world = 0
  const maxRows = Math.ceil(slopeLength / exposureHeight) + 2;

  for (let r = 0; r < maxRows; r++) {
    const rowBottom = xMaxEave - r * exposureHeight;
    // Conservative ridge bound using bottom face height at this row
    const baseRowY = baseHeight + r * 0.001;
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
  const members: FramingMember[] = [];
  const { width, depth, heightPerFloor } = state.dimensions;
  const totalFloors = state.floors.length;
  const lumberThickness = RAFTER_THICKNESS;

  const topElevation = totalFloors * heightPerFloor;
  const { overhang: eaveOverhang, inclination, type } = state.roof;
  const gableOverhang = getGableOverhang(state.roof);
  const angleRad = (inclination * Math.PI) / 180;

  const wallThickness = state.floors[0]?.walls[0]?.thickness || 0.15;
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

  if (type === 'flat') {
    // Flat roof joists/rafters sloping along inclination
    const rafterLength = (width + wallThickness) / Math.cos(angleRad) + eaveOverhang * 2;

    rafterZs.forEach((rz, idx) => {
      members.push({
        id: `roof-rafter-flat-${idx}`,
        type: 'rafter',
        position: [
          0,
          topElevation + (width / 2 + wallThickness / 2) * Math.tan(angleRad) + (rafterHeight / 2) / Math.cos(angleRad),
          rz,
        ],
        rotation: [0, 0, -angleRad],
        size: [rafterLength, rafterHeight, rafterThickness],
      });
    });
  } else {
    // Ridge beam along the Z center line (terminating inside gable boards)
    const ridgeLength = depth + gableOverhang * 2 - gableThickness * 2;
    const ridgeHeight = 0.18; // 2x8 ridge beam
    const halfGableWidth = width / 2 + wallThickness * 0.5;

    members.push({
      id: `roof-ridge-beam`,
      type: 'ridge',
      position: [0, topElevation + halfGableWidth * Math.tan(angleRad) + ridgeHeight / 2, 0],
      rotation: [0, 0, 0],
      size: [lumberThickness, ridgeHeight, ridgeLength],
    });

    const ridgeThickness = lumberThickness;
    const halfRoofWidth = halfGableWidth + eaveOverhang;
    const horizontalSpan = halfRoofWidth - ridgeThickness / 2;
    const slopeLength = horizontalSpan / Math.cos(angleRad);

    const collarSpec = computeCollarTieSpec(
      halfGableWidth,
      angleRad,
      state.roof.collarTieHeight ?? DEFAULT_COLLAR_TIE_HEIGHT,
      rafterHeight,
      ridgeThickness
    );

    rafterZs.forEach((rz, idx) => {
      // Right slope rafters
      const rightX = ridgeThickness / 2 + horizontalSpan / 2;
      const rightY = topElevation + (halfGableWidth - rightX) * Math.tan(angleRad) + (rafterHeight / 2) / Math.cos(angleRad);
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

      // Collar ties on internal rafters only
      const isInternal = rz > backWallZ && rz < frontWallZ;
      if (isInternal && collarSpec) {
        const collarY = topElevation + collarSpec.heightAbovePlate;
        members.push({
          id: `roof-collar-tie-${idx}`,
          type: 'joist',
          position: [0, collarY, rz + rafterThickness],
          rotation: [0, 0, 0],
          size: [collarSpec.collarWidth, COLLAR_TIE_HEIGHT, rafterThickness],
        });
      }
    });
  }

  return members;
}

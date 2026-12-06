import {
  Dimensions,
  InsulationConfig,
  InternalWall,
  RoofConfig,
  RoofCoversConfig,
  SubObject,
  Wall,
} from '../types';

export const JOIST_HEIGHT = 0.14;
export const HEADER_THICKNESS = 0.14;
export const DEFAULT_LUMBER_THICKNESS = 0.04;

export const DEFAULT_ROOF_COVERS: RoofCoversConfig = {
  soffitMaterial: 'decking',
  soffitThickness: 0.015,
  soffitWidth: 0.12,
  fasciaMaterial: 'wood_board',
  fasciaThickness: 0.02,
  fasciaHeight: 0.18,
  gableMaterial: 'wood_board',
  gableThickness: 0.02,
  gableHeight: 0.18,
};

export const DEFAULT_INSULATION_CONFIG: InsulationConfig = {
  material: 'rockwool',
  sheetWidth: 0.6,
  sheetLength: 1.0,
  sheetsPerPack: 6,
  insulateWalls: true,
  insulateFloor: true,
  insulateRoof: true,
  insulatePartitions: false,
};

export interface OpeningRect {
  x: number;
  z: number;
  width: number;
  depth: number;
}

export function getWallLength(wall: Pick<Wall | InternalWall, 'start' | 'end'>): number {
  const dx = wall.end[0] - wall.start[0];
  const dz = wall.end[1] - wall.start[1];
  return Math.sqrt(dx * dx + dz * dz);
}

export function getInternalWallThickness(wall: InternalWall): number {
  return wall.timberSize.width + wall.liningThickness * 2;
}

export function getWallDisplayTitle(wallId: string): string {
  switch (wallId) {
    case 'wall-front':
      return 'Front Wall';
    case 'wall-back':
      return 'Back Wall';
    case 'wall-left':
      return 'Left Wall';
    case 'wall-right':
      return 'Right Wall';
    default:
      return wallId;
  }
}

export function getFloorWallBaseHeight(
  floorLevel: number,
  totalFloors: number,
  heightPerFloor: number
): number {
  return floorLevel === totalFloors - 1 ? heightPerFloor : heightPerFloor - JOIST_HEIGHT;
}

export interface WallHeightBounds {
  baseHeight: number;
  wallBaseHeight: number;
  hLeft: number;
  hRight: number;
  isSloped: boolean;
}

export function getOuterWallHeightBounds(
  wall: Pick<Wall, 'id' | 'thickness'>,
  floorLevel: number,
  totalFloors: number,
  dimensions: Dimensions,
  roof: RoofConfig
): WallHeightBounds {
  const isTopFloor = floorLevel === totalFloors - 1;
  const isFlatRoof = roof.type === 'flat';
  const angleRad = (roof.inclination * Math.PI) / 180;
  const baseHeight = getFloorWallBaseHeight(floorLevel, totalFloors, dimensions.heightPerFloor);

  let wallBaseHeight = baseHeight;
  let hLeft = baseHeight;
  let hRight = baseHeight;
  let isSloped = false;

  if (isTopFloor && isFlatRoof) {
    if (wall.id === 'wall-left') {
      wallBaseHeight = baseHeight + dimensions.width * Math.tan(angleRad);
      hLeft = wallBaseHeight;
      hRight = wallBaseHeight;
    } else if (wall.id === 'wall-right') {
      wallBaseHeight = baseHeight;
    } else if (wall.id === 'wall-front' || wall.id === 'wall-back') {
      const hl = baseHeight + (dimensions.width + wall.thickness) * Math.tan(angleRad);
      const hr = baseHeight;
      const isBack = wall.id === 'wall-back';
      hLeft = isBack ? hr : hl;
      hRight = isBack ? hl : hr;
      isSloped = true;
    }
  }

  return { baseHeight, wallBaseHeight, hLeft, hRight, isSloped };
}

export function getOuterWallHeightAt(
  wall: Pick<Wall, 'id' | 'thickness'>,
  x: number,
  length: number,
  floorLevel: number,
  totalFloors: number,
  dimensions: Dimensions,
  roof: RoofConfig
): number {
  const bounds = getOuterWallHeightBounds(wall, floorLevel, totalFloors, dimensions, roof);
  if (bounds.isSloped && length > 0) {
    return bounds.hLeft + (x / length) * (bounds.hRight - bounds.hLeft);
  }
  return bounds.wallBaseHeight;
}

export function clampSubObjectHorizontal(
  width: number,
  position: number,
  wallLength: number,
  wallThickness: number
): { width: number; position: number } {
  const maxWidth = Math.max(0.1, wallLength - 2 * wallThickness);
  const clampedWidth = Math.min(maxWidth, width);
  const halfW = clampedWidth / 2;
  const minPos = halfW + wallThickness;
  const maxPos = wallLength - halfW - wallThickness;
  const clampedPos =
    maxPos >= minPos
      ? Math.max(minPos, Math.min(maxPos, position))
      : wallLength / 2;

  return { width: clampedWidth, position: clampedPos };
}

export function clampSubObjectVertical(
  obj: Pick<SubObject, 'type' | 'height' | 'elevation'>,
  localWallHeight: number,
  lumberThickness = DEFAULT_LUMBER_THICKNESS
): { height: number; elevation: number } {
  const topClearance = lumberThickness * 2 + HEADER_THICKNESS;
  const defaultElevation = obj.type === 'window' ? 0.9 : 0;
  const currentElevation = obj.elevation !== undefined ? obj.elevation : defaultElevation;

  if (obj.type === 'door' || (obj.type === 'opening' && currentElevation < 0.05)) {
    return {
      elevation: 0,
      height: Math.max(0.1, Math.min(localWallHeight - topClearance, obj.height)),
    };
  }

  const minElevation = lumberThickness;
  const clampedHeight = Math.max(
    0.1,
    Math.min(localWallHeight - topClearance - minElevation, obj.height)
  );
  const clampedElevation = Math.max(
    minElevation,
    Math.min(localWallHeight - topClearance - clampedHeight, currentElevation)
  );

  return { height: clampedHeight, elevation: clampedElevation };
}

export function clampSubObject(
  obj: SubObject,
  wallLength: number,
  wallThickness: number,
  getLocalHeight: (pos: number) => number,
  lumberThickness = DEFAULT_LUMBER_THICKNESS
): SubObject {
  const { width, position } = clampSubObjectHorizontal(
    obj.width,
    obj.position,
    wallLength,
    wallThickness
  );
  const { height, elevation } = clampSubObjectVertical(
    obj,
    getLocalHeight(position),
    lumberThickness
  );
  return { ...obj, width, position, height, elevation };
}

export function clampOpeningRect(
  opening: OpeningRect,
  width: number,
  depth: number
): OpeningRect {
  const oWidth = Math.max(0.5, Math.min(width - 0.4, opening.width));
  const oDepth = Math.max(0.5, Math.min(depth - 0.4, opening.depth));
  const minX = -width / 2 + oWidth / 2 + 0.2;
  const maxX = width / 2 - oWidth / 2 - 0.2;
  const minZ = -depth / 2 + oDepth / 2 + 0.2;
  const maxZ = depth / 2 - oDepth / 2 - 0.2;
  return {
    x: Math.max(minX, Math.min(maxX, opening.x)),
    z: Math.max(minZ, Math.min(maxZ, opening.z)),
    width: oWidth,
    depth: oDepth,
  };
}

export function getSheetingLabel(material: string): string {
  switch (material) {
    case 'osb_1250':
      return 'OSB Board (2500x1250mm)';
    case 'osb_625':
      return 'OSB Board (2500x625mm)';
    case 'plywood':
      return 'Construction Plywood (2440x1220mm)';
    default:
      return 'None';
  }
}

export function getSideCoverLabel(material: string): string {
  switch (material) {
    case 'rhombus':
      return 'Rhombus Wood Battens';
    case 'decking':
      return 'Classic Wooden Decking';
    case 'osb_1250':
      return 'OSB Board (2500x1250mm)';
    case 'osb_625':
      return 'OSB Board (2500x625mm)';
    case 'plasterboard':
      return 'Plasterboard (2000x1200mm)';
    default:
      return 'None';
  }
}

export function getInsulationLabel(material: string): string {
  switch (material) {
    case 'rockwool':
      return 'Rockwool Mineral Wool Slabs';
    case 'glasswool':
      return 'Glass Wool Batts / Rolls';
    case 'wood_fiber':
      return 'Wood Fiber Insulation Boards';
    case 'pir':
      return 'PIR Rigid Foam Boards';
    default:
      return 'None';
  }
}

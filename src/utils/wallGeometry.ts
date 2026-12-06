import {
  Dimensions,
  Floor,
  InsulationConfig,
  InternalWall,
  RoofConfig,
  RoofCoversConfig,
  StructuralConfig,
  SubObject,
  Wall,
  WallLayersConfig,
} from '../types';

export const DEFAULT_FLOOR_HEIGHT = 2.6;
export const MIN_FLOOR_HEIGHT = 0.3;
export const DEFAULT_JOIST_HEIGHT = 0.14;
export const JOIST_HEIGHT = DEFAULT_JOIST_HEIGHT;
export const HEADER_THICKNESS = 0.14;
export const DEFAULT_LUMBER_THICKNESS = 0.04;
export const DEFAULT_WALL_LAYERS: WallLayersConfig = { outer: 0.02, middle: 0.10, inner: 0.03 };

/**
 * Single source of truth for outer structural wall thickness, derived from `wallLayers`.
 * Accepts either a ProjectState-like object containing `wallLayers` or a `WallLayersConfig` directly.
 */
export function getOuterWallThickness(
  source: { wallLayers?: WallLayersConfig | null } | WallLayersConfig | null | undefined
): number {
  const layers =
    source && 'wallLayers' in source
      ? source.wallLayers ?? DEFAULT_WALL_LAYERS
      : (source as WallLayersConfig | null | undefined) ?? DEFAULT_WALL_LAYERS;
  const sum = (layers.outer ?? 0) + (layers.middle ?? 0) + (layers.inner ?? 0);
  return sum > 0.01 ? sum : 0.15;
}

export const DEFAULT_ROOF_COVERS: Required<RoofCoversConfig> = {
  soffitMaterial: 'decking',
  soffitThickness: 0.015,
  soffitWidth: 0.12,
  fasciaMaterial: 'wood_board',
  fasciaThickness: 0.02,
  fasciaHeight: 0.18,
  gableMaterial: 'wood_board',
  gableThickness: 0.02,
  gableHeight: 0.18,
  flashingMaterial: 'none',
  flashingPieceLength: 2.0,
  flashingOverlap: 0.10,
  flashingWidth: 0.12,
  gutterMaterial: 'none',
  gutterDiameter: 0.125,
  gutterSectionLength: 3.0,
  downspoutDiameter: 0.08,
};

export function resolveRoofCovers(roofCovers?: Partial<RoofCoversConfig> | null): Required<RoofCoversConfig> {
  return {
    ...DEFAULT_ROOF_COVERS,
    ...(roofCovers || {}),
  };
}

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

export interface RoofHalfPlane {
  /** Linear upper-bound roof line: y <= slope * x + intercept */
  slope: number;
  intercept: number;
}

export interface Rect2D {
  xStart: number;
  xEnd: number;
  yStart: number;
  yEnd: number;
}

/**
 * Subtracts rectangular opening cutouts (windows/doors) from a solid sheathing board/panel rectangle,
 * returning clean disjoint solid sub-rectangles so Three.js ExtrudeGeometry never needs degenerate
 * boundary-touching holes that triangulate across openings.
 */
export function subtractOpeningsFromRect(
  panel: Rect2D,
  openings: Rect2D[],
  minSize = 1e-3
): Rect2D[] {
  const eps = 1e-5;
  if (panel.xEnd - panel.xStart <= minSize || panel.yEnd - panel.yStart <= minSize) {
    return [];
  }

  const relevant = openings.filter(
    (o) =>
      o.xEnd > panel.xStart + eps &&
      o.xStart < panel.xEnd - eps &&
      o.yEnd > panel.yStart + eps &&
      o.yStart < panel.yEnd - eps
  );
  if (relevant.length === 0) {
    return [panel];
  }

  const rawXs: number[] = [panel.xStart, panel.xEnd];
  for (const o of relevant) {
    const lx = Math.max(panel.xStart, o.xStart);
    const rx = Math.min(panel.xEnd, o.xEnd);
    rawXs.push(lx, rx);
  }
  rawXs.sort((a, b) => a - b);

  const xs: number[] = [];
  for (const x of rawXs) {
    if (xs.length === 0 || x - xs[xs.length - 1] > eps) {
      xs.push(x);
    }
  }

  const result: Rect2D[] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const xa = xs[i];
    const xb = xs[i + 1];
    if (xb - xa <= minSize) continue;

    let ySegments: [number, number][] = [[panel.yStart, panel.yEnd]];
    for (const o of relevant) {
      if (o.xStart <= xa + eps && o.xEnd >= xb - eps) {
        const nextSegs: [number, number][] = [];
        for (const [ya, yb] of ySegments) {
          if (o.yEnd <= ya + eps || o.yStart >= yb - eps) {
            nextSegs.push([ya, yb]);
          } else {
            if (o.yStart > ya + minSize) {
              nextSegs.push([ya, Math.min(yb, o.yStart)]);
            }
            if (o.yEnd < yb - minSize) {
              nextSegs.push([Math.max(ya, o.yEnd), yb]);
            }
          }
        }
        ySegments = nextSegs;
        if (ySegments.length === 0) break;
      }
    }

    for (const [ya, yb] of ySegments) {
      if (yb - ya > minSize) {
        result.push({ xStart: xa, xEnd: xb, yStart: ya, yEnd: yb });
      }
    }
  }

  return result;
}

/**
 * Clips an axis-aligned rectangle [xStart, xEnd] x [yStart, yEnd] against one or more
 * linear roof half-planes (y <= slope * x + intercept) using Sutherland-Hodgman clipping.
 * Returns CCW polygon vertices (at least 3) or null if clipped away / degenerate.
 */
export function clipRectToRoofPlanes(
  xStart: number,
  xEnd: number,
  yStart: number,
  yEnd: number,
  planes: RoofHalfPlane[]
): [number, number][] | null {
  if (xEnd - xStart <= 1e-4 || yEnd - yStart <= 1e-4) return null;

  let poly: [number, number][] = [
    [xStart, yStart],
    [xEnd, yStart],
    [xEnd, yEnd],
    [xStart, yEnd],
  ];

  const eps = 1e-6;
  for (const { slope, intercept } of planes) {
    if (poly.length < 3) return null;
    const output: [number, number][] = [];
    const evalDist = (p: [number, number]) => p[1] - (slope * p[0] + intercept);

    for (let i = 0; i < poly.length; i++) {
      const curr = poly[i];
      const next = poly[(i + 1) % poly.length];
      const dCurr = evalDist(curr);
      const dNext = evalDist(next);
      const currIn = dCurr <= eps;
      const nextIn = dNext <= eps;

      if (currIn) {
        output.push(curr);
      }
      if (currIn !== nextIn) {
        const denom = dCurr - dNext;
        if (Math.abs(denom) > 1e-9) {
          const t = dCurr / denom;
          output.push([
            curr[0] + t * (next[0] - curr[0]),
            curr[1] + t * (next[1] - curr[1]),
          ]);
        }
      }
    }
    poly = output;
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
    Math.hypot(
      cleaned[0][0] - cleaned[cleaned.length - 1][0],
      cleaned[0][1] - cleaned[cleaned.length - 1][1]
    ) <= 1e-4
  ) {
    cleaned.pop();
  }

  if (cleaned.length < 3) return null;

  // Verify non-trivial area
  let area2 = 0;
  for (let i = 0; i < cleaned.length; i++) {
    const [x1, y1] = cleaned[i];
    const [x2, y2] = cleaned[(i + 1) % cleaned.length];
    area2 += x1 * y2 - x2 * y1;
  }
  if (Math.abs(area2) * 0.5 < 1e-4) return null;

  return cleaned;
}

export function isRoofFloorEnabled(roof: Pick<RoofConfig, 'hasRoofFloor'>): boolean {
  return roof.hasRoofFloor !== false;
}

export function getJoistHeight(structuralConfig?: Pick<StructuralConfig, 'floorJoistHeight'>): number {
  const h = structuralConfig?.floorJoistHeight;
  return h !== undefined && Number.isFinite(h) && h >= 0.06 ? h : DEFAULT_JOIST_HEIGHT;
}

/**
 * Returns the configured floor joist height for a given floor slab level:
 * - `level === floors.length` is the attic/roof ceiling floor (`roof.roofFloorJoistHeight`)
 * - `0 <= level < floors.length` is that floor's slab/joist layer (`floor.joistHeight`)
 * Falls back to the global default `getJoistHeight(structuralConfig)`.
 */
export function getFloorJoistHeightAtLevel(
  level: number,
  floors: Pick<Floor, 'level' | 'joistHeight'>[],
  roof?: Pick<RoofConfig, 'roofFloorJoistHeight'>,
  structuralConfig?: Pick<StructuralConfig, 'floorJoistHeight'>
): number {
  if (level >= floors.length) {
    const h = roof?.roofFloorJoistHeight;
    if (h !== undefined && Number.isFinite(h) && h >= 0.06) return h;
    return getJoistHeight(structuralConfig);
  }
  const f = floors.find((item) => item.level === level);
  const h = f?.joistHeight;
  if (h !== undefined && Number.isFinite(h) && h >= 0.06) return h;
  return getJoistHeight(structuralConfig);
}

/**
 * Returns the joist height of the floor/attic slab directly ABOVE `floorLevel`
 * (which walls on `floorLevel` must stop underneath so joists sit cleanly on top of the top plates).
 */
export function getJoistHeightAboveFloor(
  floorLevel: number,
  floors: Pick<Floor, 'level' | 'joistHeight'>[],
  roof?: Pick<RoofConfig, 'roofFloorJoistHeight'>,
  structuralConfig?: Pick<StructuralConfig, 'floorJoistHeight'>
): number {
  return getFloorJoistHeightAtLevel(floorLevel + 1, floors, roof, structuralConfig);
}

export function getFloorHeight(
  floor: Pick<Floor, 'height'> | undefined,
  dimensions: Pick<Dimensions, 'heightPerFloor'>
): number {
  const h = floor?.height;
  return h !== undefined && Number.isFinite(h) && h >= MIN_FLOOR_HEIGHT ? h : dimensions.heightPerFloor;
}

export function getFloorBaseElevation(
  floors: Pick<Floor, 'level' | 'height' | 'joistHeight'>[],
  targetLevel: number,
  dimensions: Pick<Dimensions, 'heightPerFloor'>,
  structuralConfig?: Pick<StructuralConfig, 'floorJoistHeight'>
): number {
  // Ground floor joists sit ON TOP of Y = 0 ([0, groundJoistH]), so floor 0 surface starts at groundJoistH
  let y = getFloorJoistHeightAtLevel(0, floors, undefined, structuralConfig);
  for (let lvl = 0; lvl < targetLevel; lvl++) {
    const f = floors.find((item) => item.level === lvl);
    y += getFloorHeight(f, dimensions);
  }
  return y;
}

export function getTotalBuildingWallHeight(
  floors: Pick<Floor, 'level' | 'height' | 'joistHeight'>[],
  dimensions: Pick<Dimensions, 'heightPerFloor'>,
  structuralConfig?: Pick<StructuralConfig, 'floorJoistHeight'>
): number {
  return getFloorBaseElevation(floors, floors.length, dimensions, structuralConfig);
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

/**
 * Base height of standard horizontal wall framing on a given floor.
 * - Whenever a floor slab/joist frame sits on top of this floor (either an upper floor
 *   or an enabled attic/ceiling roof floor), wall framing stops at `heightPerFloor - JOIST_HEIGHT`
 *   so the floor joists lie ON TOP of the double top plates without colliding.
 * - When `hasRoofFloor === false` on the top floor, walls extend all the way to the roof seat (`heightPerFloor`).
 */
export function getFloorWallBaseHeight(
  floorLevel: number,
  totalFloors: number,
  floorHeight: number,
  hasRoofFloor = true,
  joistHeight = JOIST_HEIGHT
): number {
  const isTopFloor = floorLevel === totalFloors - 1;
  if (isTopFloor && !hasRoofFloor) {
    return floorHeight;
  }
  return Math.max(DEFAULT_LUMBER_THICKNESS * 2, floorHeight - joistHeight);
}

/**
 * Local roof underside height (measured from the top floor's base elevation)
 * at a given world X coordinate.
 */
export function getRoofUndersideLocalHeight(
  worldX: number,
  dimensions: Dimensions,
  roof: RoofConfig,
  wallThickness = 0.15,
  topFloorHeight?: number
): number {
  const angleRad = (roof.inclination * Math.PI) / 180;
  const halfGableW = dimensions.width / 2 + wallThickness / 2;
  const baseH = topFloorHeight ?? dimensions.heightPerFloor;
  if (roof.type === 'flat') {
    return baseH + (halfGableW - worldX) * Math.tan(angleRad);
  }
  return baseH + (halfGableW - Math.abs(worldX)) * Math.tan(angleRad);
}

export interface WallHeightBounds {
  baseHeight: number;
  wallBaseHeight: number;
  hLeft: number;
  hRight: number;
  hPeak?: number;
  isSloped: boolean;
  isGablePeaked: boolean;
  topPlateCount: 1 | 2;
}

export function getOuterWallHeightBounds(
  wall: Pick<Wall, 'id' | 'thickness'>,
  floorLevel: number,
  totalFloors: number,
  dimensions: Dimensions,
  roof: RoofConfig,
  floorHeight?: number,
  joistHeight = JOIST_HEIGHT,
  outerWallThicknessOverride?: number
): WallHeightBounds {
  const isTopFloor = floorLevel === totalFloors - 1;
  const hasRoofFloor = isRoofFloorEnabled(roof);
  const isFlatRoof = roof.type === 'flat';
  const angleRad = (roof.inclination * Math.PI) / 180;
  const effectiveFloorHeight = floorHeight ?? dimensions.heightPerFloor;
  const baseHeight = getFloorWallBaseHeight(floorLevel, totalFloors, effectiveFloorHeight, hasRoofFloor, joistHeight);
  const topPlateCount: 1 | 2 = isTopFloor && !hasRoofFloor ? 1 : 2;
  const effectiveWallThickness = outerWallThicknessOverride ?? wall.thickness;

  let wallBaseHeight = baseHeight;
  let hLeft = baseHeight;
  let hRight = baseHeight;
  let hPeak: number | undefined;
  let isSloped = false;
  let isGablePeaked = false;

  if (isTopFloor && isFlatRoof) {
    // Surface height reaches up to the sloped flat roof (whether or not an intermediate attic floor exists at effectiveFloorHeight)
    const roofSeatBase = effectiveFloorHeight;
    if (wall.id === 'wall-left') {
      wallBaseHeight = roofSeatBase + dimensions.width * Math.tan(angleRad);
      hLeft = wallBaseHeight;
      hRight = wallBaseHeight;
    } else if (wall.id === 'wall-right') {
      wallBaseHeight = hasRoofFloor ? baseHeight : roofSeatBase;
      hLeft = wallBaseHeight;
      hRight = wallBaseHeight;
    } else if (wall.id === 'wall-front' || wall.id === 'wall-back') {
      const hl = roofSeatBase + (dimensions.width + effectiveWallThickness) * Math.tan(angleRad);
      const hr = roofSeatBase;
      const isBack = wall.id === 'wall-back';
      hLeft = isBack ? hr : hl;
      hRight = isBack ? hl : hr;
      isSloped = true;
    }
  } else if (isTopFloor && !isFlatRoof && !hasRoofFloor) {
    // Saddle roof with attic floor disabled: gable walls peak in the center up to the rafters
    if (wall.id === 'wall-front' || wall.id === 'wall-back') {
      const halfGableW = dimensions.width / 2 + effectiveWallThickness * 0.5;
      hLeft = effectiveFloorHeight;
      hRight = effectiveFloorHeight;
      hPeak = effectiveFloorHeight + halfGableW * Math.tan(angleRad);
      isGablePeaked = true;
    }
  }

  return {
    baseHeight,
    wallBaseHeight,
    hLeft,
    hRight,
    hPeak,
    isSloped,
    isGablePeaked,
    topPlateCount,
  };
}

export function getOuterWallHeightAt(
  wall: Pick<Wall, 'id' | 'thickness'>,
  x: number,
  length: number,
  floorLevel: number,
  totalFloors: number,
  dimensions: Dimensions,
  roof: RoofConfig,
  floorHeight?: number,
  joistHeight = JOIST_HEIGHT
): number {
  const isTopFloor = floorLevel === totalFloors - 1;
  const hasRoofFloor = isRoofFloorEnabled(roof);
  const effectiveFloorHeight = floorHeight ?? dimensions.heightPerFloor;

  // When an attic/ceiling floor is enabled, room openings in the top floor must stay below the ceiling floor
  if (isTopFloor && hasRoofFloor) {
    return effectiveFloorHeight - joistHeight;
  }

  const bounds = getOuterWallHeightBounds(wall, floorLevel, totalFloors, dimensions, roof, effectiveFloorHeight, joistHeight);
  if (bounds.isGablePeaked && bounds.hPeak !== undefined && length > 0) {
    const halfLen = length / 2;
    const distFromCenter = Math.abs(x - halfLen);
    const t = Math.min(1, distFromCenter / (halfLen || 1));
    return bounds.hPeak + t * (bounds.hLeft - bounds.hPeak);
  }
  if (bounds.isSloped && length > 0) {
    return bounds.hLeft + (x / length) * (bounds.hRight - bounds.hLeft);
  }
  return bounds.wallBaseHeight;
}

export interface InteriorRoomBounds {
  limitX: number; // inner lining face X = width/2 - T/2
  limitZ: number; // inner lining face Z = depth/2 - T/2
}

export function getInteriorRoomBounds(
  dimensions: Pick<Dimensions, 'width' | 'depth'>,
  wallLayers: WallLayersConfig
): InteriorRoomBounds {
  const T = wallLayers.outer + wallLayers.middle + wallLayers.inner;
  return {
    limitX: Math.max(0.2, dimensions.width / 2 - T / 2),
    limitZ: Math.max(0.2, dimensions.depth / 2 - T / 2),
  };
}

function closestPointOnSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): [number, number] {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-8) return [ax, az];
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  return [ax + t * dx, az + t * dz];
}

/**
 * Snaps a point onto the closest structural support target:
 * either one of the 4 outer wall inner faces or another internal partition wall segment.
 */
export function snapEndpointToStructuralWalls(
  px: number,
  pz: number,
  limitX: number,
  limitZ: number,
  otherWalls: Pick<InternalWall, 'id' | 'start' | 'end'>[] = [],
  excludeWallId?: string
): [number, number] {
  const cx = Math.max(-limitX, Math.min(limitX, px));
  const cz = Math.max(-limitZ, Math.min(limitZ, pz));

  const candidates: { pt: [number, number]; dist: number; priority: number }[] = [
    { pt: [-limitX, cz], dist: Math.abs(cx - -limitX), priority: 1 },
    { pt: [limitX, cz], dist: Math.abs(cx - limitX), priority: 1 },
    { pt: [cx, -limitZ], dist: Math.abs(cz - -limitZ), priority: 1 },
    { pt: [cx, limitZ], dist: Math.abs(cz - limitZ), priority: 1 },
  ];

  for (const w of otherWalls) {
    if (w.id === excludeWallId) continue;
    const pt = closestPointOnSegment(cx, cz, w.start[0], w.start[1], w.end[0], w.end[1]);
    const dist = Math.hypot(cx - pt[0], cz - pt[1]);
    // Prefer snapping to an internal wall when explicitly close to it (< 20cm)
    candidates.push({ pt, dist, priority: dist < 0.2 ? 0 : 2 });
  }

  candidates.sort((a, b) => {
    if (a.dist < 0.2 && b.dist < 0.2 && a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    return a.dist - b.dist;
  });

  return candidates[0].pt;
}

/**
 * Clips an infinite line passing through (cx, cz) in direction (cosA, sinA)
 * against the interior room rectangle [-limitX, +limitX] × [-limitZ, +limitZ]
 * so the wall spans cleanly from outer wall to outer wall.
 */
export function clipLineToRoomBounds(
  cx: number,
  cz: number,
  angleRad: number,
  limitX: number,
  limitZ: number
): { start: [number, number]; end: [number, number] } {
  const safeCx = Math.max(-limitX + 0.05, Math.min(limitX - 0.05, cx));
  const safeCz = Math.max(-limitZ + 0.05, Math.min(limitZ - 0.05, cz));
  const dx = Math.cos(angleRad);
  const dz = Math.sin(angleRad);

  let tMin = -Infinity;
  let tMax = Infinity;

  if (Math.abs(dx) > 1e-6) {
    const t1 = (-limitX - safeCx) / dx;
    const t2 = (limitX - safeCx) / dx;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
  }
  if (Math.abs(dz) > 1e-6) {
    const t1 = (-limitZ - safeCz) / dz;
    const t2 = (limitZ - safeCz) / dz;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
  }

  return {
    start: [safeCx + tMin * dx, safeCz + tMin * dz],
    end: [safeCx + tMax * dx, safeCz + tMax * dz],
  };
}

export function isPointOnStructuralWall(
  pt: [number, number],
  limitX: number,
  limitZ: number,
  otherWalls: Pick<InternalWall, 'id' | 'start' | 'end'>[] = [],
  excludeWallId?: string,
  tol = 0.015
): boolean {
  if (Math.abs(Math.abs(pt[0]) - limitX) <= tol || Math.abs(Math.abs(pt[1]) - limitZ) <= tol) {
    return true;
  }
  for (const w of otherWalls) {
    if (w.id === excludeWallId) continue;
    const cp = closestPointOnSegment(pt[0], pt[1], w.start[0], w.start[1], w.end[0], w.end[1]);
    if (Math.hypot(pt[0] - cp[0], pt[1] - cp[1]) <= tol) {
      return true;
    }
  }
  return false;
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
  lumberThickness = DEFAULT_LUMBER_THICKNESS,
  topPlateCount: 1 | 2 = 2
): { height: number; elevation: number } {
  const topClearance = lumberThickness * topPlateCount + HEADER_THICKNESS;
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
  lumberThickness = DEFAULT_LUMBER_THICKNESS,
  topPlateCount: 1 | 2 = 2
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
    lumberThickness,
    topPlateCount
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

export function getFlashingMaterialLabel(material: string): string {
  switch (material) {
    case 'steel':
      return 'Coated / Galvanized Steel';
    case 'aluminum':
      return 'Aluminum Sheet Metal';
    case 'copper':
      return 'Copper Sheet Metal';
    default:
      return 'None';
  }
}

export function getGutterMaterialLabel(material: string): string {
  switch (material) {
    case 'pvc':
      return 'PVC Rain Gutter System';
    case 'steel':
      return 'Coated / Galvanized Steel';
    case 'aluminum':
      return 'Aluminum Rain Gutter System';
    case 'copper':
      return 'Copper Rain Gutter System';
    default:
      return 'None';
  }
}

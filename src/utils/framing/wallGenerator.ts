import { InternalWall, ProjectState, SubObject } from '../../types';
import { FramingMember, getWallLayers } from '../framingEngine';
import {
  DEFAULT_LUMBER_THICKNESS,
  HEADER_THICKNESS,
  clampSubObjectVertical,
  getFloorBaseElevation,
  getFloorHeight,
  getFloorWallBaseHeight,
  getInteriorRoomBounds,
  getJoistHeightAboveFloor,
  getOuterWallHeightBounds,
  getOuterWallThickness,
  getRoofUndersideLocalHeight,
  isRoofFloorEnabled,
} from '../wallGeometry';

interface SingleWallFramingInput {
  level: number;
  floorId: string;
  wallId: string;
  idPrefix?: string;
  start: [number, number];
  end: [number, number];
  frameStart: number;
  frameEnd: number;
  subObjects: SubObject[];
  lumberThickness: number;
  studDepth: number;
  wallLz: number;
  wallYOffset: number;
  getHeightAtX: (lx: number) => number;
  peakLocalX?: number; // set when wall roof line peaks in the middle (vaulted saddle gable / partition)
  topPlateCount: 1 | 2;
  topPlate1Delta: number;
  extraStuds: { idSuffix: string; x: number }[];
  wallBlocking: boolean;
}

function generateSingleWallFraming(input: SingleWallFramingInput, outMembers: FramingMember[]): void {
  const members: Omit<FramingMember, 'group' | 'level'>[] = [];
  const {
    level,
    floorId,
    wallId,
    idPrefix = 'wall',
    start,
    end,
    frameStart,
    frameEnd,
    subObjects,
    lumberThickness,
    studDepth,
    wallLz,
    wallYOffset,
    getHeightAtX,
    peakLocalX,
    topPlateCount,
    topPlate1Delta,
    extraStuds,
    wallBlocking,
  } = input;

  const [startX, startZ] = start;
  const [endX, endZ] = end;
  const dx = endX - startX;
  const dz = endZ - startZ;
  const length = Math.sqrt(dx * dx + dz * dz);
  const frameLength = frameEnd - frameStart;
  if (length < 0.05 || frameLength < 0.05) return;

  const rotationY = -Math.atan2(dz, dx);
  const cosY = Math.cos(rotationY);
  const sinY = Math.sin(rotationY);

  // Matches Three.js Y-axis rotation matrix: [x*cos + z*sin, y, -x*sin + z*cos]
  const toWorld = (lx: number, ly: number, lz: number): [number, number, number] => [
    startX + lx * cosY + lz * sinY,
    wallYOffset + ly,
    startZ - lx * sinY + lz * cosY,
  ];

  // A. Bottom Plate (segmented around doors and floor-level openings)
  const cuts: { start: number; end: number }[] = [];
  subObjects.forEach((obj) => {
    const isDoor = obj.type === 'door';
    const isOpening = obj.type === 'opening';
    const defaultElevation = isDoor || isOpening ? 0 : 0.9;
    const currentElevation = obj.elevation !== undefined ? obj.elevation : defaultElevation;

    if ((isDoor || isOpening) && currentElevation < 0.05) {
      cuts.push({
        start: Math.max(frameStart, obj.position - obj.width / 2),
        end: Math.min(frameEnd, obj.position + obj.width / 2),
      });
    }
  });

  cuts.sort((a, b) => a.start - b.start);

  const bottomSegments: { start: number; end: number }[] = [];
  let currentX = frameStart;
  cuts.forEach((cut) => {
    if (cut.start - currentX > 0.02) {
      bottomSegments.push({ start: currentX, end: cut.start });
    }
    currentX = Math.max(currentX, cut.end);
  });
  if (frameEnd - currentX > 0.02) {
    bottomSegments.push({ start: currentX, end: frameEnd });
  }

  bottomSegments.forEach((seg, idx) => {
    const segLen = seg.end - seg.start;
    members.push({
      id: `${idPrefix}-bottom-plate-${floorId}-${wallId}-${idx}`,
      type: 'plate',
      position: toWorld((seg.start + seg.end) / 2, lumberThickness / 2, wallLz),
      rotation: [0, rotationY, 0],
      size: [segLen, lumberThickness, studDepth],
      floorId,
      wallId,
    });
  });

  // B. Top Plates (Double interlocking when supporting a floor above; Single sloped/level when open to roof)
  const emitTopPlateSegment = (segStart: number, segEnd: number, suffix: string, extraSpan = 0, yDrop = 0.5) => {
    const segSpan = segEnd - segStart;
    if (segSpan <= 0.02) return;
    const y1 = getHeightAtX(segStart);
    const y2 = getHeightAtX(segEnd);
    const midX = (segStart + segEnd) / 2;
    const avgY = (y1 + y2) / 2;
    const slopeAngle = Math.atan2(y2 - y1, segSpan);
    const cosSlope = Math.cos(slopeAngle) || 1;
    // Account for tilted box thickness so rotated top-plate corners never protrude past [segStart, segEnd]
    const slopeCornerTrim = Math.abs(slopeAngle) > 1e-4 ? lumberThickness * Math.abs(Math.sin(slopeAngle)) : 0;
    const plateLen = Math.max(0.02, (segSpan + extraSpan - slopeCornerTrim) / cosSlope);

    members.push({
      id: `${idPrefix}-${suffix}-${floorId}-${wallId}-${segStart.toFixed(2)}`,
      type: 'plate',
      position: toWorld(midX, avgY - (lumberThickness * yDrop) / cosSlope, wallLz),
      rotation: [0, rotationY, slopeAngle],
      size: [plateLen, lumberThickness, studDepth],
      floorId,
      wallId,
    });
  };

  if (topPlateCount === 2) {
    emitTopPlateSegment(frameStart, frameEnd, 'top-plate-1', topPlate1Delta, 0.5);
    emitTopPlateSegment(frameStart, frameEnd, 'top-plate-2', 0, 1.5);
  } else if (peakLocalX !== undefined && peakLocalX > frameStart + 0.05 && peakLocalX < frameEnd - 0.05) {
    // Vaulted gable / peaked partition: two sloped single top plates meeting at the ridge peak
    emitTopPlateSegment(frameStart, peakLocalX, 'top-plate-1', 0, 0.5);
    emitTopPlateSegment(peakLocalX, frameEnd, 'top-plate-1', 0, 0.5);
  } else {
    // Single top plate directly under roof rafters
    emitTopPlateSegment(frameStart, frameEnd, 'top-plate-1', 0, 0.5);
  }

  // Helper to compute vertical clearance consumed by top plate(s) at x
  const getTopPlatesVerticalThicknessAt = (lx: number): number => {
    const eps = 0.01;
    const xA = Math.max(frameStart, lx - eps);
    const xB = Math.min(frameEnd, lx + eps);
    const dxLocal = Math.max(1e-4, xB - xA);
    const slopeAngle = Math.atan2(getHeightAtX(xB) - getHeightAtX(xA), dxLocal);
    const cosSlope = Math.cos(slopeAngle) || 1;
    return (lumberThickness * topPlateCount) / cosSlope;
  };

  // C. Studs (Corner, End, Backing, T-Junction, and Spaced)
  const studSpacing = 0.6; // 60cm stud spacing
  const studCount = Math.floor(frameLength / studSpacing) + 1;
  const studLocations: number[] = [];

  const startStudX = frameStart + lumberThickness / 2;
  const endStudX = frameEnd - lumberThickness / 2;

  const openingRanges = subObjects.map((obj) => ({
    start: obj.position - obj.width / 2 - 0.1,
    end: obj.position + obj.width / 2 + 0.1,
  }));

  const isInsideOpening = (x: number) =>
    openingRanges.some((r) => x >= r.start && x <= r.end);

  const validExtraStuds = extraStuds.filter(
    (s) =>
      s.x > startStudX + lumberThickness - 0.002 &&
      s.x < endStudX - lumberThickness + 0.002 &&
      !isInsideOpening(s.x)
  );

  for (let i = 0; i < studCount; i++) {
    const x = frameStart + i * studSpacing;
    const tooCloseToExtra = validExtraStuds.some((s) => Math.abs(x - s.x) < lumberThickness + 0.01);
    if (x > startStudX + 0.03 && x < endStudX - 0.03 && !tooCloseToExtra) {
      studLocations.push(x);
    }
  }

  const pushStud = (id: string, localX: number) => {
    const wHeight = getHeightAtX(localX);
    const topPlatesV = getTopPlatesVerticalThicknessAt(localX);
    const studHeight = wHeight - lumberThickness - topPlatesV;
    if (studHeight <= 0.02) return;
    const studY = lumberThickness + studHeight / 2;
    members.push({
      id,
      type: 'stud',
      position: toWorld(localX, studY, wallLz),
      rotation: [0, rotationY, 0],
      size: [lumberThickness, studHeight, studDepth],
      floorId,
      wallId,
    });
  };

  pushStud(`${idPrefix}-stud-start-${floorId}-${wallId}`, startStudX);
  pushStud(`${idPrefix}-stud-end-${floorId}-${wallId}`, endStudX);
  validExtraStuds.forEach((s) => {
    pushStud(`${idPrefix}-stud-${s.idSuffix}-${floorId}-${wallId}`, s.x);
  });

  studLocations.forEach((sx, idx) => {
    if (!isInsideOpening(sx)) {
      pushStud(`${idPrefix}-stud-spaced-${idx}-${floorId}-${wallId}`, sx);
    }
  });

  // D. Opening Framing (King studs, Jack studs, Headers, Sills, Cripples)
  subObjects.forEach((rawObj) => {
    const isDoor = rawObj.type === 'door';
    const localWallHeightAtObj = Math.min(
      getHeightAtX(rawObj.position),
      getHeightAtX(rawObj.position - rawObj.width / 2),
      getHeightAtX(rawObj.position + rawObj.width / 2)
    );
    const { height: clampedHeight, elevation: clampedElevation } = clampSubObjectVertical(
      rawObj,
      localWallHeightAtObj,
      lumberThickness,
      topPlateCount
    );

    const obj = { ...rawObj, height: clampedHeight, elevation: clampedElevation };
    const xStart = obj.position - obj.width / 2;
    const xEnd = obj.position + obj.width / 2;
    const yStart = obj.elevation;
    const yEnd = obj.elevation + obj.height;

    // 1. King Studs
    const kingLeftX = xStart - lumberThickness * 1.5;
    const kingRightX = xEnd + lumberThickness * 1.5;
    pushStud(`${idPrefix}-stud-king-left-${floorId}-${wallId}-${obj.id}`, kingLeftX);
    pushStud(`${idPrefix}-stud-king-right-${floorId}-${wallId}-${obj.id}`, kingRightX);

    // 2. Jack Studs
    const jackLeftX = xStart - lumberThickness / 2;
    const jackRightX = xEnd + lumberThickness / 2;
    const jackHeight = yEnd - lumberThickness;

    if (jackHeight > 0.02) {
      members.push({
        id: `${idPrefix}-stud-jack-left-${floorId}-${wallId}-${obj.id}`,
        type: 'stud',
        position: toWorld(jackLeftX, lumberThickness + jackHeight / 2, wallLz),
        rotation: [0, rotationY, 0],
        size: [lumberThickness, jackHeight, studDepth],
        floorId,
        wallId,
      });
      members.push({
        id: `${idPrefix}-stud-jack-right-${floorId}-${wallId}-${obj.id}`,
        type: 'stud',
        position: toWorld(jackRightX, lumberThickness + jackHeight / 2, wallLz),
        rotation: [0, rotationY, 0],
        size: [lumberThickness, jackHeight, studDepth],
        floorId,
        wallId,
      });
    }

    // 3. Header
    const headerWidth = obj.width + lumberThickness * 2;
    members.push({
      id: `${idPrefix}-header-${floorId}-${wallId}-${obj.id}`,
      type: 'header',
      position: toWorld(obj.position, yEnd + HEADER_THICKNESS / 2, wallLz),
      rotation: [0, rotationY, 0],
      size: [headerWidth, HEADER_THICKNESS, studDepth],
      floorId,
      wallId,
    });

    // 4. Window Sill & Under-Sill Cripples
    if (!isDoor && yStart >= 0.05) {
      members.push({
        id: `${idPrefix}-sill-${floorId}-${wallId}-${obj.id}`,
        type: 'sill',
        position: toWorld(obj.position, yStart - lumberThickness / 2, wallLz),
        rotation: [0, rotationY, 0],
        size: [obj.width, lumberThickness, studDepth],
        floorId,
        wallId,
      });

      const underSillStuds = Math.floor(obj.width / 0.4) + 1;
      const crippleHeight = yStart - lumberThickness * 2;
      if (crippleHeight > 0.05) {
        for (let i = 0; i < underSillStuds; i++) {
          const cx = xStart + (i / Math.max(1, underSillStuds - 1)) * obj.width;
          members.push({
            id: `${idPrefix}-cripple-under-${i}-${floorId}-${wallId}-${obj.id}`,
            type: 'stud',
            position: toWorld(cx, lumberThickness + crippleHeight / 2, wallLz),
            rotation: [0, rotationY, 0],
            size: [lumberThickness, crippleHeight, studDepth],
            floorId,
            wallId,
          });
        }
      }
    }

    // 5. Over-Header Cripples
    const headerTopY = yEnd + HEADER_THICKNESS;
    const aboveHeaderStuds = Math.floor(obj.width / 0.4) + 1;
    for (let i = 0; i < aboveHeaderStuds; i++) {
      const cx = xStart + (i / Math.max(1, aboveHeaderStuds - 1)) * obj.width;
      const topPlatesV = getTopPlatesVerticalThicknessAt(cx);
      const crippleAboveHeight = getHeightAtX(cx) - topPlatesV - headerTopY;
      if (crippleAboveHeight > 0.05) {
        members.push({
          id: `${idPrefix}-cripple-above-${i}-${floorId}-${wallId}-${obj.id}`,
          type: 'stud',
          position: toWorld(cx, headerTopY + crippleAboveHeight / 2, wallLz),
          rotation: [0, rotationY, 0],
          size: [lumberThickness, crippleAboveHeight, studDepth],
          floorId,
          wallId,
        });
      }
    }
  });

  // E. Staggered Wall Blocking (Noggings)
  if (wallBlocking) {
    const studXCoords: number[] = [
      startStudX,
      endStudX,
      ...validExtraStuds.map((s) => s.x),
    ];
    studLocations.forEach((sx) => {
      if (!isInsideOpening(sx)) studXCoords.push(sx);
    });
    subObjects.forEach((obj) => {
      const xStart = obj.position - obj.width / 2;
      const xEnd = obj.position + obj.width / 2;
      studXCoords.push(
        xStart - lumberThickness * 1.5,
        xEnd + lumberThickness * 1.5,
        xStart - lumberThickness / 2,
        xEnd + lumberThickness / 2
      );
    });

    const sortedX = Array.from(
      new Set(studXCoords.map((x) => Math.round(x * 1000) / 1000))
    ).sort((a, b) => a - b);

    let bayIndex = 0;
    for (let j = 0; j < sortedX.length - 1; j++) {
      const x1 = sortedX[j];
      const x2 = sortedX[j + 1];
      const blockWidth = x2 - x1 - lumberThickness;
      if (blockWidth < 0.02) continue;

      const blockX = (x1 + x2) / 2;
      const insideObj = subObjects.some(
        (obj) => blockX > obj.position - obj.width / 2 - 0.01 && blockX < obj.position + obj.width / 2 + 0.01
      );
      if (insideObj) continue;

      const wHeight = getHeightAtX(blockX);
      const topPlatesV = getTopPlatesVerticalThicknessAt(blockX);
      const studHeight = wHeight - lumberThickness - topPlatesV;
      if (studHeight < 0.2) continue;
      const midHeight = lumberThickness + studHeight / 2;
      const blockY = midHeight + (bayIndex % 2 === 0 ? -0.02 : 0.02);
      bayIndex++;

      members.push({
        id: `${idPrefix}-blocking-${floorId}-${wallId}-${j}`,
        type: 'plate',
        position: toWorld(blockX, blockY, wallLz),
        rotation: [0, rotationY, 0],
        size: [blockWidth, lumberThickness, studDepth],
        floorId,
        wallId,
      });
    }
  }

  for (const m of members) {
    outMembers.push({ ...m, group: 'wall', level });
  }
}

/**
 * Computes exact local [frameStart, frameEnd] bounds for an internal partition wall so its framing:
 * - Extends cleanly through the outer wall's `inner` lining to butt flush wood-to-wood against
 *   outer wall framing (±halfFrameX, ±halfFrameZ) without ever protruding into the outer wall.
 * - Pulls back by `other.timberSize.width / 2` when terminating against another internal partition's
 *   centerline so it butts flush against the host partition's framing without overlapping it.
 */
function computeInternalWallFrameBounds(
  wall: InternalWall,
  allInternalWalls: InternalWall[],
  limitX: number,
  limitZ: number,
  inner: number
): { frameStart: number; frameEnd: number } {
  const [sx, sz] = wall.start;
  const [ex, ez] = wall.end;
  const dx = ex - sx;
  const dz = ez - sz;
  const length = Math.hypot(dx, dz);
  if (length < 0.05) return { frameStart: 0, frameEnd: length };

  const ux = dx / length;
  const uz = dz / length;
  const halfFrameX = limitX + inner;
  const halfFrameZ = limitZ + inner;
  const halfDepth = wall.timberSize.width / 2;
  // Half-depth offset projected along X and Z perpendicular to the wall axis
  const cornerMarginX = halfDepth * Math.abs(uz);
  const cornerMarginZ = halfDepth * Math.abs(ux);
  const safeHalfX = Math.max(0.05, halfFrameX - cornerMarginX);
  const safeHalfZ = Math.max(0.05, halfFrameZ - cornerMarginZ);

  const tol = 0.03;

  // Determine exact signed local coordinate adjustment at an endpoint touching an outer wall
  const adjustForOuterWall = (px: number, pz: number, outUx: number, outUz: number): number | null => {
    let bestExt: number | null = null;
    if (outUx < -0.1 && Math.abs(px - -limitX) <= tol) {
      // Pointing toward -X outer wall: reach -safeHalfX exactly
      const ext = (px - -safeHalfX) / Math.abs(outUx);
      bestExt = bestExt === null ? ext : Math.min(bestExt, ext);
    } else if (outUx > 0.1 && Math.abs(px - limitX) <= tol) {
      // Pointing toward +X outer wall: reach +safeHalfX exactly
      const ext = (safeHalfX - px) / Math.abs(outUx);
      bestExt = bestExt === null ? ext : Math.min(bestExt, ext);
    }

    if (outUz < -0.1 && Math.abs(pz - -limitZ) <= tol) {
      const ext = (pz - -safeHalfZ) / Math.abs(outUz);
      bestExt = bestExt === null ? ext : Math.min(bestExt, ext);
    } else if (outUz > 0.1 && Math.abs(pz - limitZ) <= tol) {
      const ext = (safeHalfZ - pz) / Math.abs(outUz);
      bestExt = bestExt === null ? ext : Math.min(bestExt, ext);
    }
    return bestExt;
  };

  // Determine pullback if endpoint terminates on another internal wall's centerline
  const adjustForHostInternalWall = (px: number, pz: number): number => {
    let pullback = 0;
    for (const other of allInternalWalls) {
      if (other.id === wall.id) continue;
      const odx = other.end[0] - other.start[0];
      const odz = other.end[1] - other.start[1];
      const olen = Math.hypot(odx, odz);
      if (olen < 0.05) continue;
      const oux = odx / olen;
      const ouz = odz / olen;
      const cross = Math.abs(ux * ouz - uz * oux);
      if (cross < 0.15) continue; // nearly parallel
      const proj = (px - other.start[0]) * oux + (pz - other.start[1]) * ouz;
      if (proj < -tol || proj > olen + tol) continue;
      const perpDist = Math.abs((px - other.start[0]) * -ouz + (pz - other.start[1]) * oux);
      if (perpDist <= other.timberSize.width / 2 + tol) {
        const needed = (other.timberSize.width / 2 - perpDist) / cross;
        if (needed > pullback) pullback = needed;
      }
    }
    return pullback;
  };

  const outerStartExt = adjustForOuterWall(sx, sz, -ux, -uz);
  let frameStart =
    outerStartExt !== null ? -outerStartExt : adjustForHostInternalWall(sx, sz);

  const outerEndExt = adjustForOuterWall(ex, ez, ux, uz);
  let frameEnd =
    outerEndExt !== null ? length + outerEndExt : length - adjustForHostInternalWall(ex, ez);

  // Hard clamp both ends strictly inside outer wall inner framing box [-safeHalfX, +safeHalfX] × [-safeHalfZ, +safeHalfZ]
  if (Math.abs(ux) > 1e-6) {
    const tA = (-safeHalfX - sx) / ux;
    const tB = (safeHalfX - sx) / ux;
    frameStart = Math.max(frameStart, Math.min(tA, tB));
    frameEnd = Math.min(frameEnd, Math.max(tA, tB));
  }
  if (Math.abs(uz) > 1e-6) {
    const tA = (-safeHalfZ - sz) / uz;
    const tB = (safeHalfZ - sz) / uz;
    frameStart = Math.max(frameStart, Math.min(tA, tB));
    frameEnd = Math.min(frameEnd, Math.max(tA, tB));
  }

  return { frameStart, frameEnd };
}

export function generateWalls(state: ProjectState): FramingMember[] {
  const members: FramingMember[] = [];
  const totalFloors = state.floors.length;
  const { outer, middle, inner } = getWallLayers(state);
  const wallLz = (inner - outer) / 2;
  const wallBlocking = Boolean(state.structuralConfig?.wallBlocking);
  const hasRoofFloor = isRoofFloorEnabled(state.roof);
  const { limitX, limitZ } = getInteriorRoomBounds(state.dimensions, { outer, middle, inner });

  state.floors.forEach((floor) => {
    const isTopFloor = floor.level === totalFloors - 1;
    const floorHeight = getFloorHeight(floor, state.dimensions);
    const joistHeight = getJoistHeightAboveFloor(floor.level, state.floors, state.roof, state.structuralConfig);
    const wallYOffset = getFloorBaseElevation(state.floors, floor.level, state.dimensions, state.structuralConfig);
    const floorInternalWalls = floor.internalWalls || [];
    const outerWallThickness = getOuterWallThickness(state);

    // External walls
    floor.walls.forEach((wall) => {
      const length = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]);
      const bounds = getOuterWallHeightBounds(
        wall,
        floor.level,
        totalFloors,
        state.dimensions,
        state.roof,
        floorHeight,
        joistHeight,
        outerWallThickness
      );

      let frameStart = 0;
      let frameEnd = length;
      let topPlate1Delta = 0;
      const extraStuds: { idSuffix: string; x: number }[] = [];

      if (wall.id === 'wall-front' || wall.id === 'wall-back') {
        frameStart = outer;
        frameEnd = length - outer;
        topPlate1Delta = -2 * middle;
        // Californian 3-stud corner backing studs
        extraStuds.push(
          { idSuffix: 'corner-backing-0', x: frameStart + middle + DEFAULT_LUMBER_THICKNESS / 2 },
          { idSuffix: 'corner-backing-1', x: frameEnd - middle - DEFAULT_LUMBER_THICKNESS / 2 }
        );
      } else if (wall.id === 'wall-left' || wall.id === 'wall-right') {
        frameStart = -inner;
        frameEnd = length + inner;
        topPlate1Delta = 2 * middle;
      }

      if (isTopFloor && hasRoofFloor) {
        // 1. Room wall framing stops below the attic/ceiling floor joists (`floorHeight - joistHeight`)
        //    with standard horizontal double top plates so the ceiling floor frame lies ON TOP of them.
        const roomWallHeight = Math.max(DEFAULT_LUMBER_THICKNESS * 2, floorHeight - joistHeight);
        generateSingleWallFraming(
          {
            level: floor.level,
            floorId: floor.id,
            wallId: wall.id,
            start: wall.start,
            end: wall.end,
            frameStart,
            frameEnd,
            subObjects: wall.subObjects,
            lumberThickness: DEFAULT_LUMBER_THICKNESS,
            studDepth: middle,
            wallLz,
            wallYOffset,
            getHeightAtX: () => roomWallHeight,
            topPlateCount: 2,
            topPlate1Delta,
            extraStuds,
            wallBlocking,
          },
          members
        );

        // 2. If flat roof has slope > 0, generate parapet wedge framing ON TOP OF the ceiling floor (Y >= topElevation)
        if (state.roof.type === 'flat' && state.roof.inclination > 0.1 && wall.id !== 'wall-right') {
          const wedgeHeightAt = (lx: number) => {
            if (bounds.isSloped && length > 0) {
              const fullY = bounds.hLeft + (lx / length) * (bounds.hRight - bounds.hLeft);
              return Math.max(0, fullY - floorHeight);
            }
            return Math.max(0, bounds.wallBaseHeight - floorHeight);
          };

          if (Math.max(wedgeHeightAt(frameStart), wedgeHeightAt(frameEnd)) >= DEFAULT_LUMBER_THICKNESS * 2) {
            generateSingleWallFraming(
              {
                level: floor.level,
                floorId: floor.id,
                wallId: wall.id,
                idPrefix: 'wall-parapet',
                start: wall.start,
                end: wall.end,
                frameStart,
                frameEnd,
                subObjects: [],
                lumberThickness: DEFAULT_LUMBER_THICKNESS,
                studDepth: middle,
                wallLz,
                wallYOffset: wallYOffset + floorHeight,
                getHeightAtX: wedgeHeightAt,
                topPlateCount: 1,
                topPlate1Delta: 0,
                extraStuds: [],
                wallBlocking: false,
              },
              members
            );
          }
        }
      } else {
        // Either a lower floor (`topPlateCount = 2`, horizontal) OR top floor with attic floor disabled (`topPlateCount = 1`, studs go all the way to roof!)
        const getHeightAtX = (lx: number): number => {
          if (bounds.isGablePeaked && bounds.hPeak !== undefined && length > 0) {
            const halfLen = length / 2;
            const t = Math.min(1, Math.abs(lx - halfLen) / (halfLen || 1));
            return bounds.hPeak + t * (bounds.hLeft - bounds.hPeak);
          }
          if (bounds.isSloped && length > 0) {
            return bounds.hLeft + (lx / length) * (bounds.hRight - bounds.hLeft);
          }
          return bounds.wallBaseHeight;
        };

        generateSingleWallFraming(
          {
            level: floor.level,
            floorId: floor.id,
            wallId: wall.id,
            start: wall.start,
            end: wall.end,
            frameStart,
            frameEnd,
            subObjects: wall.subObjects,
            lumberThickness: DEFAULT_LUMBER_THICKNESS,
            studDepth: middle,
            wallLz,
            wallYOffset,
            getHeightAtX,
            peakLocalX: bounds.isGablePeaked ? length / 2 : undefined,
            topPlateCount: bounds.topPlateCount,
            topPlate1Delta: bounds.topPlateCount === 2 ? topPlate1Delta : 0,
            extraStuds,
            wallBlocking,
          },
          members
        );
      }
    });

    // Internal partition walls
    const internalBaseHeight = getFloorWallBaseHeight(floor.level, totalFloors, floorHeight, hasRoofFloor, joistHeight);
    const internalTopPlateCount: 1 | 2 = isTopFloor && !hasRoofFloor ? 1 : 2;

    floorInternalWalls.forEach((wall) => {
      const [sx, sz] = wall.start;
      const [ex, ez] = wall.end;
      const dx = ex - sx;
      const dz = ez - sz;
      const length = Math.hypot(dx, dz);
      if (length < 0.05) return;
      const ux = dx / length;

      const { frameStart, frameEnd } = computeInternalWallFrameBounds(
        wall,
        floorInternalWalls,
        limitX,
        limitZ,
        inner
      );

      const getInternalHeightAtX = (lx: number): number => {
        if (isTopFloor && !hasRoofFloor) {
          const wx = sx + lx * ux;
          return getRoofUndersideLocalHeight(wx, state.dimensions, state.roof, outerWallThickness, floorHeight);
        }
        return internalBaseHeight;
      };

      // If open to a saddle roof and this internal wall crosses X = 0, split single top plate at X = 0 ridge
      let peakLocalX: number | undefined;
      if (isTopFloor && !hasRoofFloor && state.roof.type === 'saddle' && Math.abs(ux) > 1e-4) {
        const lxAtRidge = -sx / ux;
        if (lxAtRidge > frameStart + 0.05 && lxAtRidge < frameEnd - 0.05) {
          peakLocalX = lxAtRidge;
        }
      }

      generateSingleWallFraming(
        {
          level: floor.level,
          floorId: floor.id,
          wallId: wall.id,
          start: wall.start,
          end: wall.end,
          frameStart,
          frameEnd,
          subObjects: wall.subObjects,
          lumberThickness: wall.timberSize.thickness,
          studDepth: wall.timberSize.width,
          wallLz: 0,
          wallYOffset,
          getHeightAtX: getInternalHeightAtX,
          peakLocalX,
          topPlateCount: internalTopPlateCount,
          topPlate1Delta: 0,
          extraStuds: [],
          wallBlocking,
        },
        members
      );
    });
  });

  return members;
}

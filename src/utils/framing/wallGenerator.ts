import { ProjectState, SubObject } from '../../types';
import { FramingMember, getWallLayers } from '../framingEngine';
import {
  DEFAULT_LUMBER_THICKNESS,
  HEADER_THICKNESS,
  clampSubObjectVertical,
  getFloorWallBaseHeight,
  getOuterWallHeightBounds,
} from '../wallGeometry';

interface SingleWallFramingInput {
  floorId: string;
  wallId: string;
  start: [number, number];
  end: [number, number];
  frameStart: number;
  frameEnd: number;
  subObjects: SubObject[];
  lumberThickness: number;
  studDepth: number;
  wallLz: number;
  wallYOffset: number;
  yStart: number;
  yEnd: number;
  topPlate1Delta: number;
  cornersBacking: number[];
  wallBlocking: boolean;
}

function generateSingleWallFraming(input: SingleWallFramingInput, members: FramingMember[]): void {
  const {
    floorId,
    wallId,
    start,
    end,
    frameStart,
    frameEnd,
    subObjects,
    lumberThickness,
    studDepth,
    wallLz,
    wallYOffset,
    yStart: topYStart,
    yEnd: topYEnd,
    topPlate1Delta,
    cornersBacking,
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

  const getWallHeightAtX = (x: number): number => {
    if (topYStart !== topYEnd) {
      return topYStart + (x / length) * (topYEnd - topYStart);
    }
    return topYStart;
  };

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
      id: `wall-bottom-plate-${floorId}-${wallId}-${idx}`,
      type: 'plate',
      position: toWorld((seg.start + seg.end) / 2, lumberThickness / 2, wallLz),
      rotation: [0, rotationY, 0],
      size: [segLen, lumberThickness, studDepth],
      floorId,
      wallId,
    });
  });

  // B. Top Plates (Double, interlocking at outer corners by exact studDepth)
  const frameMidX = (frameStart + frameEnd) / 2;
  const frameYStart = getWallHeightAtX(frameStart);
  const frameYEnd = getWallHeightAtX(frameEnd);
  const avgY = (frameYStart + frameYEnd) / 2;
  const slopeAngle = Math.atan2(frameYEnd - frameYStart, frameLength);
  const cosSlope = Math.cos(slopeAngle) || 1;
  const lowerPlateLen = frameLength / cosSlope;
  const upperPlateLen = (frameLength + topPlate1Delta) / cosSlope;

  // Upper top plate (interlocking across/inside corners by ±2*studDepth)
  members.push({
    id: `wall-top-plate-1-${floorId}-${wallId}-0.00`,
    type: 'plate',
    position: toWorld(frameMidX, avgY - lumberThickness / 2, wallLz),
    rotation: [0, rotationY, slopeAngle],
    size: [upperPlateLen, lumberThickness, studDepth],
    floorId,
    wallId,
  });
  // Lower top plate (matches exact framing span [frameStart, frameEnd])
  members.push({
    id: `wall-top-plate-2-${floorId}-${wallId}-0.00`,
    type: 'plate',
    position: toWorld(frameMidX, avgY - lumberThickness * 1.5, wallLz),
    rotation: [0, rotationY, slopeAngle],
    size: [lowerPlateLen, lumberThickness, studDepth],
    floorId,
    wallId,
  });

  // C. Studs (Californian Corner, End, and Spaced)
  const studSpacing = 0.6; // 60cm stud spacing
  const studCount = Math.floor(frameLength / studSpacing) + 1;
  const studLocations: number[] = [];

  for (let i = 0; i < studCount; i++) {
    const x = frameStart + i * studSpacing;
    const tooCloseToBacking = cornersBacking.some((bx) => Math.abs(x - bx) < lumberThickness + 0.01);
    if (x > frameStart + 0.05 && x < frameEnd - 0.05 && !tooCloseToBacking) {
      studLocations.push(x);
    }
  }

  const openingRanges = subObjects.map((obj) => ({
    start: obj.position - obj.width / 2 - 0.1,
    end: obj.position + obj.width / 2 + 0.1,
  }));

  const isInsideOpening = (x: number) =>
    openingRanges.some((r) => x >= r.start && x <= r.end);

  const pushStud = (id: string, localX: number) => {
    const wHeight = getWallHeightAtX(localX);
    const studHeight = wHeight - lumberThickness * 3; // Subtract bottom plate (1) + double top plate (2)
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

  pushStud(`wall-stud-start-${floorId}-${wallId}`, frameStart + lumberThickness / 2);
  pushStud(`wall-stud-end-${floorId}-${wallId}`, frameEnd - lumberThickness / 2);
  cornersBacking.forEach((bx, idx) => {
    pushStud(`wall-stud-corner-backing-${idx}-${floorId}-${wallId}`, bx);
  });

  studLocations.forEach((sx, idx) => {
    if (!isInsideOpening(sx)) {
      pushStud(`wall-stud-spaced-${idx}-${floorId}-${wallId}`, sx);
    }
  });

  // D. Opening Framing (King studs, Jack studs, Headers, Sills, Cripples)
  subObjects.forEach((rawObj) => {
    const isDoor = rawObj.type === 'door';
    const localWallHeightAtObj = getWallHeightAtX(rawObj.position);
    const { height: clampedHeight, elevation: clampedElevation } = clampSubObjectVertical(
      rawObj,
      localWallHeightAtObj,
      lumberThickness
    );

    const obj = { ...rawObj, height: clampedHeight, elevation: clampedElevation };
    const xStart = obj.position - obj.width / 2;
    const xEnd = obj.position + obj.width / 2;
    const yStart = obj.elevation;
    const yEnd = obj.elevation + obj.height;

    // 1. King Studs
    const kingLeftX = xStart - lumberThickness * 1.5;
    const kingRightX = xEnd + lumberThickness * 1.5;
    pushStud(`wall-stud-king-left-${floorId}-${wallId}-${obj.id}`, kingLeftX);
    pushStud(`wall-stud-king-right-${floorId}-${wallId}-${obj.id}`, kingRightX);

    // 2. Jack Studs
    const jackLeftX = xStart - lumberThickness / 2;
    const jackRightX = xEnd + lumberThickness / 2;
    const jackHeight = yEnd - lumberThickness;

    members.push({
      id: `wall-stud-jack-left-${floorId}-${wallId}-${obj.id}`,
      type: 'stud',
      position: toWorld(jackLeftX, lumberThickness + jackHeight / 2, wallLz),
      rotation: [0, rotationY, 0],
      size: [lumberThickness, jackHeight, studDepth],
      floorId,
      wallId,
    });
    members.push({
      id: `wall-stud-jack-right-${floorId}-${wallId}-${obj.id}`,
      type: 'stud',
      position: toWorld(jackRightX, lumberThickness + jackHeight / 2, wallLz),
      rotation: [0, rotationY, 0],
      size: [lumberThickness, jackHeight, studDepth],
      floorId,
      wallId,
    });

    // 3. Header
    const headerWidth = obj.width + lumberThickness * 2;
    members.push({
      id: `wall-header-${floorId}-${wallId}-${obj.id}`,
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
        id: `wall-sill-${floorId}-${wallId}-${obj.id}`,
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
            id: `wall-cripple-under-${i}-${floorId}-${wallId}-${obj.id}`,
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
    const crippleAboveHeight = localWallHeightAtObj - lumberThickness * 2 - headerTopY;
    if (crippleAboveHeight > 0.05) {
      const aboveHeaderStuds = Math.floor(obj.width / 0.4) + 1;
      for (let i = 0; i < aboveHeaderStuds; i++) {
        const cx = xStart + (i / Math.max(1, aboveHeaderStuds - 1)) * obj.width;
        members.push({
          id: `wall-cripple-above-${i}-${floorId}-${wallId}-${obj.id}`,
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
      frameStart + lumberThickness / 2,
      frameEnd - lumberThickness / 2,
      ...cornersBacking,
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

      const wHeight = getWallHeightAtX(blockX);
      const studHeight = wHeight - lumberThickness * 3;
      const midHeight = lumberThickness + studHeight / 2;
      const blockY = midHeight + (bayIndex % 2 === 0 ? -0.02 : 0.02);
      bayIndex++;

      members.push({
        id: `wall-blocking-${floorId}-${wallId}-${j}`,
        type: 'plate',
        position: toWorld(blockX, blockY, wallLz),
        rotation: [0, rotationY, 0],
        size: [blockWidth, lumberThickness, studDepth],
        floorId,
        wallId,
      });
    }
  }
}

export function generateWalls(state: ProjectState): FramingMember[] {
  const members: FramingMember[] = [];
  const { heightPerFloor } = state.dimensions;
  const totalFloors = state.floors.length;
  const { outer, middle, inner } = getWallLayers(state);
  const wallLz = (inner - outer) / 2;
  const wallBlocking = Boolean(state.structuralConfig?.wallBlocking);

  state.floors.forEach((floor) => {
    const wallYOffset = floor.level * heightPerFloor;

    // External walls
    floor.walls.forEach((wall) => {
      const length = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]);
      const bounds = getOuterWallHeightBounds(wall, floor.level, totalFloors, state.dimensions, state.roof);

      let frameStart = 0;
      let frameEnd = length;
      let topPlate1Delta = 0;
      const cornersBacking: number[] = [];

      if (wall.id === 'wall-front' || wall.id === 'wall-back') {
        // Front/back framing sits inside the outer cladding layer [outer, length - outer]
        // matching the exact outer rim joist width (outerW = width + T - 2*outer)
        frameStart = outer;
        frameEnd = length - outer;
        // Upper top plate stops flush against side wall upper top plates (shortened by middle at each end)
        topPlate1Delta = -2 * middle;
        // Californian 3-stud corner backing studs: flush with side wall inner framing face, providing interior nailer lip
        cornersBacking.push(
          frameStart + middle + DEFAULT_LUMBER_THICKNESS / 2,
          frameEnd - middle - DEFAULT_LUMBER_THICKNESS / 2
        );
      } else if (wall.id === 'wall-left' || wall.id === 'wall-right') {
        // Side wall framing extends by +inner at both ends to butt flush against front/back framing inner faces
        // (independent of inner lining thickness: length + 2*inner = outerD - 2*middle)
        frameStart = -inner;
        frameEnd = length + inner;
        // Upper top plate extends by middle at each end to interlock across front/back lower top plates
        topPlate1Delta = 2 * middle;
      }

      generateSingleWallFraming(
        {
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
          yStart: bounds.isSloped ? bounds.hLeft : bounds.wallBaseHeight,
          yEnd: bounds.isSloped ? bounds.hRight : bounds.wallBaseHeight,
          topPlate1Delta,
          cornersBacking,
          wallBlocking,
        },
        members
      );
    });

    // Internal partition walls
    const internalWallHeight = getFloorWallBaseHeight(floor.level, totalFloors, heightPerFloor);
    (floor.internalWalls || []).forEach((wall) => {
      const length = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]);
      generateSingleWallFraming(
        {
          floorId: floor.id,
          wallId: wall.id,
          start: wall.start,
          end: wall.end,
          frameStart: 0,
          frameEnd: length,
          subObjects: wall.subObjects,
          lumberThickness: wall.timberSize.thickness,
          studDepth: wall.timberSize.width,
          wallLz: 0,
          wallYOffset,
          yStart: internalWallHeight,
          yEnd: internalWallHeight,
          topPlate1Delta: 0,
          cornersBacking: [],
          wallBlocking,
        },
        members
      );
    });
  });

  return members;
}

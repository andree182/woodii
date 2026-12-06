import { ProjectState } from '../../types';
import { FramingMember, getWallLayers } from '../framingEngine';
import { getFloorBaseElevation, getFloorJoistHeightAtLevel, isRoofFloorEnabled } from '../wallGeometry';

export function generateFloorJoists(state: ProjectState): FramingMember[] {
  const allMembers: FramingMember[] = [];
  const { width, depth } = state.dimensions;
  const totalFloors = state.floors.length;
  const maxFloorLevel = isRoofFloorEnabled(state.roof) ? totalFloors : totalFloors - 1;
  const joistThickness = 0.04;

  for (let level = 0; level <= maxFloorLevel; level++) {
    const members: Omit<FramingMember, 'group' | 'level'>[] = [];
    const floorY = getFloorBaseElevation(state.floors, level, state.dimensions, state.structuralConfig);
    const joistHeight = getFloorJoistHeightAtLevel(level, state.floors, state.roof, state.structuralConfig);

    // Find the floor at this level (or the top-most floor if level = totalFloors)
    const floor = state.floors.find(f => f.level === level) || state.floors[state.floors.length - 1];
    if (!floor) continue;
    const memberFloorId = level === totalFloors ? 'floor-roof' : floor.id;

    const { outer, middle, inner } = getWallLayers(state);
    const T_total = outer + middle + inner;
    const outerW = width + T_total - 2 * outer;
    const outerD = depth + T_total - 2 * outer;

    const zRimFrontInner = outerD / 2 - joistThickness;
    const zRimBackInner = -outerD / 2 + joistThickness;
    const fullJoistSpan = outerD - joistThickness * 2;
    const centerY = floorY - joistHeight / 2;

    // Front and Back Rim Joists
    members.push({
      id: `floor-rim-front-${level}`,
      type: 'joist',
      position: [0, centerY, outerD / 2 - joistThickness / 2],
      rotation: [0, 0, 0],
      size: [outerW, joistHeight, joistThickness],
      floorId: memberFloorId,
    });
    members.push({
      id: `floor-rim-back-${level}`,
      type: 'joist',
      position: [0, centerY, -outerD / 2 + joistThickness / 2],
      rotation: [0, 0, 0],
      size: [outerW, joistHeight, joistThickness],
      floorId: memberFloorId,
    });

    // Regular floor joists running along Z (depth)
    const joistSpacing = 0.4; // 40cm spacing
    const halfWidth = outerW / 2;

    // Space the joists symmetrically and flush with the outer left and right faces of the floor slab
    const spacingWidth = outerW - joistThickness;
    const numSpaces = Math.max(1, Math.ceil(spacingWidth / joistSpacing));
    const actualSpacing = spacingWidth / numSpaces;
    const joistCount = numSpaces + 1;

    const opening = level === totalFloors ? state.roof.roofOpening : floor.floorOpening;

    // Opening framing bounds (trimmers on left/right, headers on front/back)
    const xLeft = opening ? opening.x - opening.width / 2 : 0;
    const xRight = opening ? opening.x + opening.width / 2 : 0;
    const zBack = opening ? opening.z - opening.depth / 2 : 0;
    const zFront = opening ? opening.z + opening.depth / 2 : 0;

    const leftTrimmerX = xLeft - joistThickness / 2;
    const rightTrimmerX = xRight + joistThickness / 2;
    const zHeaderFront = Math.min(zRimFrontInner - joistThickness / 2, zFront + joistThickness / 2);
    const zHeaderBack = Math.max(zRimBackInner + joistThickness / 2, zBack - joistThickness / 2);

    const blockingJoistXs: number[] = [];

    for (let i = 0; i < joistCount; i++) {
      const joistX = -halfWidth + joistThickness / 2 + i * actualSpacing;
      const isOuterEdge = i === 0 || i === joistCount - 1;

      if (opening) {
        const overlapsTrimmer =
          !isOuterEdge &&
          (Math.abs(joistX - leftTrimmerX) < joistThickness - 0.001 ||
            Math.abs(joistX - rightTrimmerX) < joistThickness - 0.001);
        if (overlapsTrimmer) {
          continue;
        }

        const insideOpeningX =
          joistX > leftTrimmerX + joistThickness / 2 + 0.001 &&
          joistX < rightTrimmerX - joistThickness / 2 - 0.001;

        if (insideOpeningX) {
          // Tail joists: cut flush at the outer faces of front and back headers
          const frontStart = zHeaderFront + joistThickness / 2;
          const frontLength = zRimFrontInner - frontStart;
          if (frontLength > 0.02) {
            members.push({
              id: `floor-joist-${level}-${i}-front`,
              type: 'joist',
              position: [joistX, centerY, frontStart + frontLength / 2],
              rotation: [0, 0, 0],
              size: [joistThickness, joistHeight, frontLength],
              floorId: memberFloorId,
            });
          }

          const backEnd = zHeaderBack - joistThickness / 2;
          const backLength = backEnd - zRimBackInner;
          if (backLength > 0.02) {
            members.push({
              id: `floor-joist-${level}-${i}-back`,
              type: 'joist',
              position: [joistX, centerY, zRimBackInner + backLength / 2],
              rotation: [0, 0, 0],
              size: [joistThickness, joistHeight, backLength],
              floorId: memberFloorId,
            });
          }
          continue;
        }
      }

      // Regular uncut joist
      blockingJoistXs.push(joistX);
      members.push({
        id: `floor-joist-${level}-${i}`,
        type: 'joist',
        position: [joistX, centerY, 0],
        rotation: [0, 0, 0],
        size: [joistThickness, joistHeight, fullJoistSpan],
        floorId: memberFloorId,
      });
    }

    // Complete 4-sided Floor Opening Frame: Left/Right Trimmer Joists + Front/Back Headers
    if (opening) {
      // Left Trimmer Joist (connects front & back rim joists)
      members.push({
        id: `floor-trimmer-left-${level}`,
        type: 'joist',
        position: [leftTrimmerX, centerY, 0],
        rotation: [0, 0, 0],
        size: [joistThickness, joistHeight, fullJoistSpan],
        floorId: memberFloorId,
      });
      blockingJoistXs.push(leftTrimmerX);

      // Right Trimmer Joist (connects front & back rim joists)
      members.push({
        id: `floor-trimmer-right-${level}`,
        type: 'joist',
        position: [rightTrimmerX, centerY, 0],
        rotation: [0, 0, 0],
        size: [joistThickness, joistHeight, fullJoistSpan],
        floorId: memberFloorId,
      });
      blockingJoistXs.push(rightTrimmerX);

      // Front Header (butt-jointed flush between inner faces of Left & Right Trimmer Joists)
      members.push({
        id: `floor-header-front-${level}`,
        type: 'header',
        position: [opening.x, centerY, zHeaderFront],
        rotation: [0, 0, 0],
        size: [opening.width, joistHeight, joistThickness],
        floorId: memberFloorId,
      });

      // Back Header (butt-jointed flush between inner faces of Left & Right Trimmer Joists)
      members.push({
        id: `floor-header-back-${level}`,
        type: 'header',
        position: [opening.x, centerY, zHeaderBack],
        rotation: [0, 0, 0],
        size: [opening.width, joistHeight, joistThickness],
        floorId: memberFloorId,
      });
    }

    // Floor blocking (Joist bridging) along centerline (Z = 0)
    if (state.structuralConfig?.floorBlocking) {
      const sortedXs = [...blockingJoistXs].sort((a, b) => a - b);
      let bayIdx = 0;

      for (let i = 0; i < sortedXs.length - 1; i++) {
        const x1 = sortedXs[i];
        const x2 = sortedXs[i + 1];
        const blockWidth = x2 - x1 - joistThickness;
        if (blockWidth < 0.02) continue;

        const blockX = (x1 + x2) / 2;
        const zOffset = bayIdx % 2 === 0 ? -0.02 : 0.02;

        if (opening) {
          const overlapsOpeningX = blockX > xLeft - 0.005 && blockX < xRight + 0.005;
          const overlapsOpeningZ =
            zOffset + joistThickness / 2 > zHeaderBack - joistThickness / 2 - 0.005 &&
            zOffset - joistThickness / 2 < zHeaderFront + joistThickness / 2 + 0.005;
          if (overlapsOpeningX && overlapsOpeningZ) continue;
        }

        bayIdx++;
        members.push({
          id: `floor-blocking-${level}-${i}`,
          type: 'joist',
          position: [blockX, centerY, zOffset],
          rotation: [0, 0, 0],
          size: [blockWidth, joistHeight, joistThickness],
          floorId: memberFloorId,
        });
      }
    }

    for (const m of members) {
      allMembers.push({ ...m, group: 'floor', level });
    }
  }

  return allMembers;
}

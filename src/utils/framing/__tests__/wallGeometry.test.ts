import { describe, it, expect } from './testUtils';
import {
  DEFAULT_FLOOR_HEIGHT,
  JOIST_HEIGHT,
  clampOpeningRect,
  clampSubObject,
  clipLineToRoomBounds,
  clipRectToRoofPlanes,
  getFloorBaseElevation,
  getInteriorRoomBounds,
  getOuterWallHeightAt,
  getOuterWallHeightBounds,
  getTotalBuildingWallHeight,
} from '../../wallGeometry';
import { generateWalls } from '../wallGenerator';
import { generateFloorJoists } from '../floorGenerator';
import { generateRoof } from '../roofGenerator';
import { generateScrews } from '../screwGenerator';
import { ProjectState } from '../../../types';
import { createOuterWalls } from '../../../store';

function makeProjectState(overrides?: Partial<ProjectState>): ProjectState {
  const dimensions = overrides?.dimensions ?? { width: 4.0, depth: 3.0, heightPerFloor: 2.4 };
  const wallLayers = overrides?.wallLayers ?? { outer: 0.02, middle: 0.10, inner: 0.03 };
  const thickness = wallLayers.outer + wallLayers.middle + wallLayers.inner;

  return {
    buildingType: 'garden_saddle',
    dimensions,
    floors: [
      {
        id: 'floor-0',
        level: 0,
        walls: createOuterWalls(dimensions.width, dimensions.depth, thickness, 0),
        internalWalls: [],
      },
    ],
    roof: {
      type: 'saddle',
      inclination: 25,
      overhang: 0.3,
      thickness: 0.2,
      constructionWidth: 0.1,
    },
    foundation: { type: 'slab' },
    wallLayers,
    wallPreset: 'custom',
    structuralConfig: { wallBlocking: true, floorBlocking: false, showDimensionsOnDrag: true },
    topCover: {
      material: 'shingles',
      width: 1.0,
      height: 0.33,
      visibleWidth: 1.0,
      visibleHeight: 0.145,
      sheetingMaterial: 'osb_1250',
      sheetingThickness: 0.015,
    },
    wallCovers: {
      external: { material: 'rhombus', width: 0.09, length: 4.0, thickness: 0.02, gap: 0.01 },
      internal: { material: 'osb_1250', width: 1.25, length: 2.5, thickness: 0.012 },
    },
    roofCovers: {
      soffitMaterial: 'decking',
      soffitThickness: 0.015,
      soffitWidth: 0.12,
      fasciaMaterial: 'wood_board',
      fasciaThickness: 0.02,
      fasciaHeight: 0.18,
      gableMaterial: 'wood_board',
      gableThickness: 0.02,
      gableHeight: 0.18,
    },
    uiState: {
      selectedId: null,
      selectedType: null,
      seeThroughMode: 'solid',
      currentFloorView: -1,
      isDragging: false,
      draggedId: null,
      draggedType: null,
    },
    ...overrides,
  };
}

describe('Wall Geometry & Framing Invariants', () => {
  it('computes consistent flat-roof sloped heights when open to roof vs below ceiling floor', () => {
    const dimensions = { width: 4.0, depth: 3.0, heightPerFloor: 2.4 };
    const openRoof = {
      type: 'flat' as const,
      inclination: 10,
      overhang: 0.3,
      hasRoofFloor: false,
      thickness: 0.2,
      constructionWidth: 0.1,
    };
    const tan10 = Math.tan((10 * Math.PI) / 180);
    const thickness = 0.15;

    const leftBounds = getOuterWallHeightBounds({ id: 'wall-left', thickness }, 0, 1, dimensions, openRoof);
    const rightBounds = getOuterWallHeightBounds({ id: 'wall-right', thickness }, 0, 1, dimensions, openRoof);
    expect(leftBounds.wallBaseHeight).toBeCloseTo(2.4 + 4.0 * tan10, 4);
    expect(rightBounds.wallBaseHeight).toBeCloseTo(2.4, 4);
    expect(leftBounds.topPlateCount).toBe(1);

    // Front wall goes left->right (high->low), back wall goes right->left (low->high)
    const frontLen = dimensions.width + thickness;
    const frontStart = getOuterWallHeightAt({ id: 'wall-front', thickness }, 0, frontLen, 0, 1, dimensions, openRoof);
    const frontEnd = getOuterWallHeightAt({ id: 'wall-front', thickness }, frontLen, frontLen, 0, 1, dimensions, openRoof);
    const backStart = getOuterWallHeightAt({ id: 'wall-back', thickness }, 0, frontLen, 0, 1, dimensions, openRoof);
    const backEnd = getOuterWallHeightAt({ id: 'wall-back', thickness }, frontLen, frontLen, 0, 1, dimensions, openRoof);

    expect(frontStart).toBeCloseTo(2.4 + frontLen * tan10, 4);
    expect(frontEnd).toBeCloseTo(2.4, 4);
    expect(backStart).toBeCloseTo(2.4, 4);
    expect(backEnd).toBeCloseTo(2.4 + frontLen * tan10, 4);

    // With attic/ceiling floor enabled, room height is capped below the ceiling joists (heightPerFloor - 0.14)
    const atticRoof = { ...openRoof, hasRoofFloor: true };
    const cappedH = getOuterWallHeightAt({ id: 'wall-front', thickness }, 1.0, frontLen, 0, 1, dimensions, atticRoof);
    expect(cappedH).toBeCloseTo(2.4 - JOIST_HEIGHT, 4);
  });

  it('clamps openings inside corner studs and below top plate + header clearance', () => {
    const clampedDoor = clampSubObject(
      { id: 'd1', type: 'door', position: 0.05, width: 0.9, height: 2.5, elevation: 0.5 },
      4.15,
      0.15,
      () => 2.4
    );
    expect(clampedDoor.elevation).toBe(0);
    expect(clampedDoor.height).toBeCloseTo(2.4 - 0.22, 4);
    expect(clampedDoor.position).toBeCloseTo(0.45 + 0.15, 4);

    const clampedWindow = clampSubObject(
      { id: 'w1', type: 'window', position: 4.1, width: 1.0, height: 1.0, elevation: 1.8 },
      4.15,
      0.15,
      () => 2.4
    );
    expect(clampedWindow.position).toBeCloseTo(4.15 - 0.5 - 0.15, 4);
    expect(clampedWindow.elevation).toBeCloseTo(2.4 - 0.22 - 1.0, 4);
  });

  it('clamps floor/roof openings within footprint with 20cm rim clearance', () => {
    const clamped = clampOpeningRect({ x: 5, z: -5, width: 10, depth: 1.0 }, 4.0, 3.0);
    expect(clamped.width).toBeCloseTo(3.6, 4);
    expect(clamped.x).toBeCloseTo(0, 4);
    expect(clamped.z).toBeCloseTo(-3.0 / 2 + 0.5 + 0.2, 4);
  });

  it('generates Californian 3-stud corners and flush interlocking double top plates regardless of outer/inner layer thickness', () => {
    const layerConfigs = [
      { outer: 0.02, middle: 0.10, inner: 0.03 }, // default
      { outer: 0.035, middle: 0.10, inner: 0.00 }, // diffusion-closed
      { outer: 0.02, middle: 0.10, inner: 0.08 }, // thick inner layer (previously deformed!)
      { outer: 0.015, middle: 0.05, inner: 0.04 }, // thin stud playhouse with thick inner
    ];

    for (const wallLayers of layerConfigs) {
      const state = makeProjectState({ wallLayers });
      const { width, depth } = state.dimensions;
      const { outer, middle, inner } = wallLayers;
      const T = outer + middle + inner;
      const halfFrameW = (width + T - 2 * outer) / 2;
      const halfFrameD = (depth + T - 2 * outer) / 2;
      const halfFrameWIn = halfFrameW - middle;
      const halfFrameDIn = halfFrameD - middle;

      const members = generateWalls(state);

      const frontBacking = members.filter((m) => m.id.includes('corner-backing') && m.wallId === 'wall-front');
      const leftBacking = members.filter((m) => m.id.includes('corner-backing') && m.wallId === 'wall-left');
      expect(frontBacking.length).toBe(2);
      expect(leftBacking.length).toBe(0);

      const frontUpper = members.find((m) => m.id.includes('wall-top-plate-1') && m.wallId === 'wall-front')!;
      const frontLower = members.find((m) => m.id.includes('wall-top-plate-2') && m.wallId === 'wall-front')!;
      const leftUpper = members.find((m) => m.id.includes('wall-top-plate-1') && m.wallId === 'wall-left')!;
      const leftLower = members.find((m) => m.id.includes('wall-top-plate-2') && m.wallId === 'wall-left')!;
      const rightUpper = members.find((m) => m.id.includes('wall-top-plate-1') && m.wallId === 'wall-right')!;

      // 1. Interlocking delta is strictly 2 * middle (stud depth), never 2 * wall.thickness
      expect(frontLower.size[0] - frontUpper.size[0]).toBeCloseTo(2 * middle, 4);
      expect(leftUpper.size[0] - leftLower.size[0]).toBeCloseTo(2 * middle, 4);

      // 2. Front framing sits flush with outer rim joist Z = +halfFrameD and spans [-halfFrameW, +halfFrameW]
      expect(frontLower.position[2] + frontLower.size[2] / 2).toBeCloseTo(halfFrameD, 4);
      expect(frontLower.position[2] - frontLower.size[2] / 2).toBeCloseTo(halfFrameDIn, 4);
      expect(frontLower.size[0]).toBeCloseTo(halfFrameW * 2, 4);

      // 3. Left & right framing outer X sits flush at ±halfFrameW, inner X at ±halfFrameWIn
      expect(leftLower.position[0] - leftLower.size[2] / 2).toBeCloseTo(-halfFrameW, 4);
      expect(leftLower.position[0] + leftLower.size[2] / 2).toBeCloseTo(-halfFrameWIn, 4);
      expect(rightUpper.position[0] + rightUpper.size[2] / 2).toBeCloseTo(halfFrameW, 4);

      // 4. Side lower top plates butt flush against front/back inner framing faces (zero gap, zero overlap)
      expect(leftLower.position[2] + leftLower.size[0] / 2).toBeCloseTo(halfFrameDIn, 4);
      expect(leftLower.position[2] - leftLower.size[0] / 2).toBeCloseTo(-halfFrameDIn, 4);

      // 5. Side upper top plates extend flush to front/back outer framing faces (±halfFrameD)
      expect(leftUpper.position[2] + leftUpper.size[0] / 2).toBeCloseTo(halfFrameD, 4);
      expect(leftUpper.position[2] - leftUpper.size[0] / 2).toBeCloseTo(-halfFrameD, 4);

      // 6. Front upper top plate butts flush against left/right upper top plates (±halfFrameWIn)
      expect(frontUpper.position[0] - frontUpper.size[0] / 2).toBeCloseTo(-halfFrameWIn, 4);
      expect(frontUpper.position[0] + frontUpper.size[0] / 2).toBeCloseTo(halfFrameWIn, 4);

      // 7. Californian corner backing stud sits flush against left wall inner framing face (-halfFrameWIn)
      const leftCornerBacking = frontBacking.find((m) => m.position[0] < 0)!;
      expect(leftCornerBacking.position[0] - leftCornerBacking.size[0] / 2).toBeCloseTo(-halfFrameWIn, 4);
    }
  });

  it('generates internal partition framing using custom timberSize without corner backing', () => {
    const state = makeProjectState();
    state.floors[0].internalWalls = [
      {
        id: 'internal-floor-0-1',
        start: [-1.0, 0],
        end: [1.0, 0],
        timberSize: { thickness: 0.04, width: 0.07 },
        liningThickness: 0.0125,
        subObjects: [{ id: 'd-int', type: 'door', position: 1.0, width: 0.8, height: 2.0 }],
      },
    ];
    const members = generateWalls(state);
    const intMembers = members.filter((m) => m.wallId === 'internal-floor-0-1');

    expect(intMembers.length).toBeGreaterThan(5);
    expect(intMembers.filter((m) => m.id.includes('corner-backing')).length).toBe(0);

    const intTop1 = intMembers.find((m) => m.id.includes('wall-top-plate-1'))!;
    const intTop2 = intMembers.find((m) => m.id.includes('wall-top-plate-2'))!;
    expect(intTop1.size[0]).toBeCloseTo(2.0, 4);
    expect(intTop2.size[0]).toBeCloseTo(2.0, 4);
    expect(intTop1.size[2]).toBeCloseTo(0.07, 4);
  });

  it('places roof-floor rim/joist framing strictly ON TOP of wall double top plates without overlap', () => {
    for (const roofType of ['saddle', 'flat'] as const) {
      const state = makeProjectState({
        roof: {
          type: roofType,
          inclination: 12,
          overhang: 0.3,
          hasRoofFloor: true,
          thickness: 0.2,
          constructionWidth: 0.1,
        },
      });

      const walls = generateWalls(state);
      const floors = generateFloorJoists(state);

      const isRoofFloorMember = (id: string) =>
        /^floor-(?:rim-front|rim-back|trimmer-left|trimmer-right|header-front|header-back)-1$|^floor-(?:joist|blocking)-1-/.test(id);
      const roofFloorJoists = floors.filter((m) => isRoofFloorMember(m.id));
      expect(roofFloorJoists.length).toBeGreaterThan(2);

      const roofFloorBottomY = Math.min(...roofFloorJoists.map((j) => j.position[1] - j.size[1] / 2));
      const roofFloorTopY = Math.max(...roofFloorJoists.map((j) => j.position[1] + j.size[1] / 2));
      // Ground floor joists sit on [0, JOIST_HEIGHT], so floor-0 finishes at JOIST_HEIGHT + 2.4
      expect(roofFloorBottomY).toBeCloseTo(2.4, 4);
      expect(roofFloorTopY).toBeCloseTo(2.4 + JOIST_HEIGHT, 4);

      // Every room wall top plate must finish at or below roofFloorBottomY (2.26m)
      const roomTopPlates = walls.filter((m) => m.id.startsWith('wall-top-plate-'));
      expect(roomTopPlates.length).toBe(8);
      for (const p of roomTopPlates) {
        const plateTopY = p.position[1] + p.size[1] / 2;
        if (plateTopY > roofFloorBottomY + 1e-4) {
          throw new Error(`Top plate ${p.id} (topY=${plateTopY}) collides with roof floor (bottomY=${roofFloorBottomY})`);
        }
      }

      // On sloped flat roof, parapet framing must sit strictly ON TOP of roofFloorTopY (2.40m)
      if (roofType === 'flat') {
        const parapetMembers = walls.filter((m) => m.id.startsWith('wall-parapet-'));
        expect(parapetMembers.length).toBeGreaterThan(2);
        for (const pm of parapetMembers) {
          const pmBottomY = pm.position[1] - pm.size[1] / 2;
          if (pmBottomY < roofFloorTopY - 1e-4) {
            throw new Error(`Parapet member ${pm.id} (bottomY=${pmBottomY}) overlaps roof floor (topY=${roofFloorTopY})`);
          }
        }
      }
    }
  });

  it('omits roof floor & double top plates and extends studs directly to the roof when hasRoofFloor is false', () => {
    for (const roofType of ['flat', 'saddle'] as const) {
      const state = makeProjectState({
        roof: {
          type: roofType,
          inclination: 8,
          overhang: 0.3,
          hasRoofFloor: false,
          thickness: 0.2,
          constructionWidth: 0.1,
        },
      });

      const floorMembers = generateFloorJoists(state);
      const isRoofFloorMember = (id: string) =>
        /^floor-(?:rim-front|rim-back|trimmer-left|trimmer-right|header-front|header-back)-1$|^floor-(?:joist|blocking)-1-/.test(id);
      const roofFloorMembers = floorMembers.filter((m) => isRoofFloorMember(m.id));
      expect(roofFloorMembers.length).toBe(0);

      const wallMembers = generateWalls(state);
      // Must NOT generate any lower double top plate (`wall-top-plate-2`)
      const doublePlates = wallMembers.filter((m) => m.id.includes('wall-top-plate-2'));
      expect(doublePlates.length).toBe(0);

      // Right eave wall studs start at groundJoistH (0.14) and reach up to 0.14 + 2.40 - 0.04 = 2.50m
      const rightStartStud = wallMembers.find((m) => m.id === 'wall-stud-start-floor-0-wall-right')!;
      const studTopY = rightStartStud.position[1] + rightStartStud.size[1] / 2;
      expect(studTopY).toBeCloseTo(JOIST_HEIGHT + 2.4 - 0.04, 4);
    }
  });

  it('connects internal partition framing symmetrically flush to outer walls without protruding or creating double studs', () => {
    const wallLayers = { outer: 0.02, middle: 0.10, inner: 0.05 };
    const state = makeProjectState({ wallLayers });
    const { limitX, limitZ } = getInteriorRoomBounds(state.dimensions, wallLayers);
    const halfFrameX = limitX + wallLayers.inner;
    const halfFrameZ = limitZ + wallLayers.inner;
    const clippedX = clipLineToRoomBounds(0, 0.9, 0, limitX, limitZ);
    const clippedZ = clipLineToRoomBounds(-0.8, 0, Math.PI / 2, limitX, limitZ);

    state.floors[0].internalWalls = [
      {
        id: 'internal-floor-0-x',
        start: clippedX.start,
        end: clippedX.end,
        timberSize: { thickness: 0.04, width: 0.07 },
        liningThickness: 0.0125,
        subObjects: [],
      },
      {
        id: 'internal-floor-0-z',
        start: clippedZ.start,
        end: clippedZ.end,
        timberSize: { thickness: 0.04, width: 0.07 },
        liningThickness: 0.0125,
        subObjects: [],
      },
      // T-junction partition terminating against internal-floor-0-x at (-0.2, 0.9) and wall-back at (-0.2, -limitZ)
      {
        id: 'internal-floor-0-t',
        start: [-0.2, -limitZ],
        end: [-0.2, 0.9],
        timberSize: { thickness: 0.04, width: 0.07 },
        liningThickness: 0.0125,
        subObjects: [],
      },
    ];

    const members = generateWalls(state);

    // 1. No unwanted T-junction double studs are created anywhere
    expect(members.filter((m) => m.id.includes('tjunction')).length).toBe(0);

    // 2. X-aligned partition butts symmetrically flush at ±halfFrameX with 0 protrusion
    const xTop = members.find((m) => m.wallId === 'internal-floor-0-x' && m.id.includes('wall-top-plate-1'))!;
    expect(xTop.position[0] - xTop.size[0] / 2).toBeCloseTo(-halfFrameX, 4);
    expect(xTop.position[0] + xTop.size[0] / 2).toBeCloseTo(halfFrameX, 4);
    // Top of internal wall matches outer wall double top plating exactly (JOIST_HEIGHT + 2.4 - JOIST_HEIGHT = 2.4m)
    expect(xTop.position[1] + xTop.size[1] / 2).toBeCloseTo(2.4, 4);

    // 3. Z-aligned partition butts symmetrically flush at ±halfFrameZ with 0 protrusion
    const zTop = members.find((m) => m.wallId === 'internal-floor-0-z' && m.id.includes('wall-top-plate-1'))!;
    expect(zTop.position[2] - zTop.size[0] / 2).toBeCloseTo(-halfFrameZ, 4);
    expect(zTop.position[2] + zTop.size[0] / 2).toBeCloseTo(halfFrameZ, 4);

    // 4. T-junction partition stops flush at host internal wall's stud face (0.9 - 0.07/2 = 0.865) instead of protruding to centerline
    const tTop = members.find((m) => m.wallId === 'internal-floor-0-t' && m.id.includes('wall-top-plate-1'))!;
    expect(tTop.position[2] - tTop.size[0] / 2).toBeCloseTo(-halfFrameZ, 4);
    expect(tTop.position[2] + tTop.size[0] / 2).toBeCloseTo(0.9 - 0.07 / 2, 4);

    // 5. When hasRoofFloor is false (vaulted), sloped internal wall reaches roof without protruding horizontally into outer walls
    const vaulted = makeProjectState({
      wallLayers,
      roof: {
        type: 'saddle',
        inclination: 25,
        overhang: 0.3,
        hasRoofFloor: false,
        thickness: 0.14,
        constructionWidth: 0.1,
      },
    });
    vaulted.floors[0].internalWalls = [
      {
        id: 'internal-vaulted-x',
        start: clippedX.start,
        end: clippedX.end,
        timberSize: { thickness: 0.04, width: 0.07 },
        liningThickness: 0.0125,
        subObjects: [],
      },
    ];
    const vaultedMembers = generateWalls(vaulted).filter((m) => m.wallId === 'internal-vaulted-x');
    expect(vaultedMembers.filter((m) => m.id.includes('top-plate-2')).length).toBe(0);
    for (const m of vaultedMembers) {
      const rz = m.rotation[2];
      const halfSpanX = (m.size[0] / 2) * Math.abs(Math.cos(rz)) + (m.size[1] / 2) * Math.abs(Math.sin(rz));
      if (m.position[0] - halfSpanX < -halfFrameX - 1e-3 || m.position[0] + halfSpanX > halfFrameX + 1e-3) {
        throw new Error(`Vaulted internal member ${m.id} protrudes into outer wall: [${m.position[0] - halfSpanX}, ${m.position[0] + halfSpanX}] vs ±${halfFrameX}`);
      }
    }
  });

  it('supports per-floor height overrides (default 2.6m) and adjustable floor joist height across walls, floors, and roof', () => {
    expect(DEFAULT_FLOOR_HEIGHT).toBeCloseTo(2.6, 4);
    const base = makeProjectState({
      dimensions: { width: 4.0, depth: 3.0, heightPerFloor: 2.6 },
      structuralConfig: { wallBlocking: false, floorBlocking: false, floorJoistHeight: 0.22 },
    });
    // Add a shorter 2nd floor (1.9m) under the roof
    base.floors = [
      { ...base.floors[0], height: 2.6 },
      {
        id: 'floor-1',
        level: 1,
        height: 1.9,
        walls: createOuterWalls(4.0, 3.0, 0.15, 1),
        internalWalls: [],
      },
    ];

    expect(getFloorBaseElevation(base.floors, 0, base.dimensions, base.structuralConfig)).toBeCloseTo(0.22, 4);
    expect(getFloorBaseElevation(base.floors, 1, base.dimensions, base.structuralConfig)).toBeCloseTo(2.82, 4);
    expect(getTotalBuildingWallHeight(base.floors, base.dimensions, base.structuralConfig)).toBeCloseTo(4.72, 4);

    const floorMembers = generateFloorJoists(base);
    const wallMembers = generateWalls(base);
    const roofMembers = generateRoof(base);

    // Ground floor joists sit ON TOP of Y = 0 ([0, 0.22]), never underground!
    const rim0 = floorMembers.find((m) => m.id === 'floor-rim-front-0')!;
    const rim1 = floorMembers.find((m) => m.id === 'floor-rim-front-1')!;
    const rim2 = floorMembers.find((m) => m.id === 'floor-rim-front-2')!;
    expect(rim0.size[1]).toBeCloseTo(0.22, 4);
    expect(rim0.position[1] - rim0.size[1] / 2).toBeCloseTo(0, 4);
    expect(rim0.position[1] + rim0.size[1] / 2).toBeCloseTo(0.22, 4);
    expect(rim1.position[1] + rim1.size[1] / 2).toBeCloseTo(2.82, 4);
    expect(rim1.position[1] - rim1.size[1] / 2).toBeCloseTo(2.6, 4);
    expect(rim2.position[1] + rim2.size[1] / 2).toBeCloseTo(4.72, 4);
    expect(rim2.position[1] - rim2.size[1] / 2).toBeCloseTo(4.5, 4);

    // Ground screws sit directly under Y = 0 ([-0.80, 0]) supporting the bottom of ground joists
    const screwsState = { ...base, foundation: { type: 'screws' as const } };
    const screws = generateScrews(screwsState);
    expect(screws.length).toBeGreaterThan(0);
    expect(screws[0].position[1] + screws[0].size[1] / 2).toBeCloseTo(0, 4);

    // Floor 0 walls start on top of ground joists (0.22m) and stop cleanly under Floor 1 joists (2.60m)
    const f0BottomPlate = wallMembers.find((m) => m.floorId === 'floor-0' && m.id.includes('wall-bottom-plate'))!;
    const f0TopPlate = wallMembers.find((m) => m.floorId === 'floor-0' && m.id.includes('wall-top-plate-1'))!;
    expect(f0BottomPlate.position[1] - f0BottomPlate.size[1] / 2).toBeCloseTo(0.22, 4);
    expect(f0TopPlate.position[1] + f0TopPlate.size[1] / 2).toBeCloseTo(2.6, 4);

    // Floor 1 walls start at 2.82m and stop cleanly under roof floor joists (4.50m)
    const f1BottomPlate = wallMembers.find((m) => m.floorId === 'floor-1' && m.id.includes('wall-bottom-plate'))!;
    const f1TopPlate = wallMembers.find((m) => m.floorId === 'floor-1' && m.id.includes('wall-top-plate-1'))!;
    expect(f1BottomPlate.position[1] - f1BottomPlate.size[1] / 2).toBeCloseTo(2.82, 4);
    expect(f1TopPlate.position[1] + f1TopPlate.size[1] / 2).toBeCloseTo(4.5, 4);

    // Ridge beam sits at the cumulative total height (4.72m + gable rise)
    const ridge = roofMembers.find((m) => m.id === 'roof-ridge-beam')!;
    const expectedRidgeBase = 4.72 + (4.0 / 2 + 0.15 / 2) * Math.tan((25 * Math.PI) / 180);
    expect(ridge.position[1] - ridge.size[1] / 2).toBeCloseTo(expectedRidgeBase, 4);

    // Supports independent per-floor joist heights (ground=0.18, floor-1=0.24, attic=0.10)
    const perFloorJoists = makeProjectState({
      dimensions: { width: 4.0, depth: 3.0, heightPerFloor: 2.6 },
      roof: { ...base.roof, hasRoofFloor: true, roofFloorJoistHeight: 0.10 },
    });
    perFloorJoists.floors = [
      { ...perFloorJoists.floors[0], height: 2.6, joistHeight: 0.18 },
      {
        id: 'floor-1',
        level: 1,
        height: 2.0,
        joistHeight: 0.24,
        walls: createOuterWalls(4.0, 3.0, 0.15, 1),
        internalWalls: [],
      },
    ];
    const pfJoists = generateFloorJoists(perFloorJoists);
    const pfWalls = generateWalls(perFloorJoists);
    const pfRim0 = pfJoists.find((m) => m.id === 'floor-rim-front-0')!;
    expect(pfRim0.size[1]).toBeCloseTo(0.18, 4);
    expect(pfRim0.position[1] - pfRim0.size[1] / 2).toBeCloseTo(0, 4);
    expect(pfJoists.find((m) => m.id === 'floor-rim-front-1')!.size[1]).toBeCloseTo(0.24, 4);
    expect(pfJoists.find((m) => m.id === 'floor-rim-front-2')!.size[1]).toBeCloseTo(0.10, 4);
    // Floor 0 walls must stop underneath Floor 1's 0.24m joists (0.18 + 2.6 - 0.24 = 2.54m)
    const pf0Top = pfWalls.find((m) => m.floorId === 'floor-0' && m.id.includes('wall-top-plate-1'))!;
    expect(pf0Top.position[1] + pf0Top.size[1] / 2).toBeCloseTo(2.54, 4);
    // Floor 1 walls must stop underneath Attic's 0.10m joists (0.18 + 4.6 - 0.10 = 4.68m)
    const pf1Top = pfWalls.find((m) => m.floorId === 'floor-1' && m.id.includes('wall-top-plate-1'))!;
    expect(pf1Top.position[1] + pf1Top.size[1] / 2).toBeCloseTo(4.68, 4);

    // Supports knee-wall loft floors down to 0.3m without negative stud heights
    const lowLoft = makeProjectState({
      dimensions: { width: 4.0, depth: 3.0, heightPerFloor: 2.6 },
      roof: { ...base.roof, hasRoofFloor: false },
    });
    lowLoft.floors = [
      { ...lowLoft.floors[0], height: 2.6 },
      {
        id: 'floor-1',
        level: 1,
        height: 0.3,
        walls: createOuterWalls(4.0, 3.0, 0.15, 1),
        internalWalls: [],
      },
    ];
    expect(getTotalBuildingWallHeight(lowLoft.floors, lowLoft.dimensions, lowLoft.structuralConfig)).toBeCloseTo(3.04, 4);
    const lowLoftWalls = generateWalls(lowLoft).filter((m) => m.floorId === 'floor-1');
    expect(lowLoftWalls.length).toBeGreaterThan(4);
    for (const m of lowLoftWalls) {
      expect(m.size[1]).toBeGreaterThan(0.01);
    }
  });

  it('clips sheathing boards and OSB sheets cleanly at sloped roof ends without protruding or forming full-width triangles', () => {
    // 1. Saddle roof gable (x in [0, 4], eave 2.40, peak 3.40 at x=2.0 -> slope = ±0.5)
    const saddlePlanes = [
      { slope: 0.5, intercept: 2.4 },
      { slope: -0.5, intercept: 4.4 },
    ];
    // Horizontal rhombus board y in [2.60, 2.70] across full width [0, 4]
    const saddleStrip = clipRectToRoofPlanes(0, 4.0, 2.6, 2.7, saddlePlanes)!;
    expect(saddleStrip).toBeDefined();
    expect(saddleStrip.length).toBe(4); // Mitered trapezoid, NOT a full-width triangle!
    const xs = saddleStrip.map((p) => p[0]);
    expect(Math.min(...xs)).toBeCloseTo(0.4, 4); // (2.6 - 2.4) / 0.5 = 0.4
    expect(Math.max(...xs)).toBeCloseTo(3.6, 4); // (4.4 - 2.6) / 0.5 = 3.6
    // Every vertex must lie strictly below both roof slopes
    for (const [px, py] of saddleStrip) {
      for (const plane of saddlePlanes) {
        if (py > plane.slope * px + plane.intercept + 1e-4) {
          throw new Error(`Saddle sheathing vertex (${px}, ${py}) protrudes above roof`);
        }
      }
    }

    // 2. Flat roof sloped wall (y = 3.0 - 0.15 * x across [0, 4], i.e. 3.0m on left down to 2.4m on right)
    const flatPlanes = [{ slope: -0.15, intercept: 3.0 }];
    // OSB sheet x in [2.5, 4.0], y in [1.25, 2.50]: roof crosses y=2.50 at x = 3.3333
    const osbCornerCut = clipRectToRoofPlanes(2.5, 4.0, 1.25, 2.5, flatPlanes)!;
    expect(osbCornerCut.length).toBe(5); // Pentagon: horizontal top from 2.5 to 3.333, mitered corner to (4.0, 2.4)
    for (const [px, py] of osbCornerCut) {
      if (py > -0.15 * px + 3.0 + 1e-4) {
        throw new Error(`Flat roof OSB vertex (${px}, ${py}) protrudes above roof`);
      }
    }

    // Upper horizontal strip y in [2.60, 2.70] across [0, 4]: must stop where roof hits y=2.60 (x = 2.6667)
    const flatStrip = clipRectToRoofPlanes(0, 4.0, 2.6, 2.7, flatPlanes)!;
    expect(flatStrip.length).toBe(4);
    expect(Math.max(...flatStrip.map((p) => p[0]))).toBeCloseTo(0.4 / 0.15, 4);

    // Strip completely above roof returns null
    const aboveRoof = clipRectToRoofPlanes(0, 4.0, 3.5, 3.6, saddlePlanes);
    expect(aboveRoof).toBe(null);
  });
});

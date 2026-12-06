import { describe, it, expect } from './testUtils';
import {
  JOIST_HEIGHT,
  clampOpeningRect,
  clampSubObject,
  clipLineToRoomBounds,
  clipRectToRoofPlanes,
  getInteriorRoomBounds,
  getOuterWallHeightAt,
  getOuterWallHeightBounds,
} from '../../wallGeometry';
import { generateWalls } from '../wallGenerator';
import { generateFloorJoists } from '../floorGenerator';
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
      expect(roofFloorBottomY).toBeCloseTo(2.4 - JOIST_HEIGHT, 4);
      expect(roofFloorTopY).toBeCloseTo(2.4, 4);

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

      // Right eave wall studs must reach all the way up to 2.40 - 0.04 (single top plate) = 2.36m
      const rightStartStud = wallMembers.find((m) => m.id === 'wall-stud-start-floor-0-wall-right')!;
      const studTopY = rightStartStud.position[1] + rightStartStud.size[1] / 2;
      expect(studTopY).toBeCloseTo(2.4 - 0.04, 4);
    }
  });

  it('connects internal partition framing flush to outer wall framing across inner lining and adds T-junction studs', () => {
    const wallLayers = { outer: 0.02, middle: 0.10, inner: 0.05 };
    const state = makeProjectState({ wallLayers });
    const { limitX, limitZ } = getInteriorRoomBounds(state.dimensions, wallLayers);
    // Z = 0.9m is clear of the default 1.0m side window centered at Z = 0 on wall-right
    const clipped = clipLineToRoomBounds(0, 0.9, 0, limitX, limitZ);

    state.floors[0].internalWalls = [
      {
        id: 'internal-floor-0-1',
        start: clipped.start,
        end: clipped.end,
        timberSize: { thickness: 0.04, width: 0.07 },
        liningThickness: 0.0125,
        subObjects: [],
      },
    ];

    const members = generateWalls(state);
    const intTopPlate = members.find(
      (m) => m.wallId === 'internal-floor-0-1' && m.id.includes('wall-top-plate-1')
    )!;

    // Outer wall inner framing face is at ±(limitX + inner)
    const expectedFrameSpan = 2 * (limitX + wallLayers.inner);
    expect(intTopPlate.size[0]).toBeCloseTo(expectedFrameSpan, 4);

    // Both left and right outer walls must receive 2 T-junction backing studs where the partition connects
    const leftTJunction = members.filter((m) => m.wallId === 'wall-left' && m.id.includes('tjunction'));
    const rightTJunction = members.filter((m) => m.wallId === 'wall-right' && m.id.includes('tjunction'));
    expect(leftTJunction.length).toBe(2);
    expect(rightTJunction.length).toBe(2);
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

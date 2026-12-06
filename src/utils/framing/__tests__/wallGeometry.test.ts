import { describe, it, expect } from './testUtils';
import {
  clampOpeningRect,
  clampSubObject,
  getOuterWallHeightAt,
  getOuterWallHeightBounds,
} from '../../wallGeometry';
import { generateWalls } from '../wallGenerator';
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
  it('computes consistent flat-roof sloped heights across all four outer walls', () => {
    const dimensions = { width: 4.0, depth: 3.0, heightPerFloor: 2.4 };
    const roof = { type: 'flat' as const, inclination: 10, overhang: 0.3, thickness: 0.2, constructionWidth: 0.1 };
    const tan10 = Math.tan((10 * Math.PI) / 180);
    const thickness = 0.15;

    const leftBounds = getOuterWallHeightBounds({ id: 'wall-left', thickness }, 0, 1, dimensions, roof);
    const rightBounds = getOuterWallHeightBounds({ id: 'wall-right', thickness }, 0, 1, dimensions, roof);
    expect(leftBounds.wallBaseHeight).toBeCloseTo(2.4 + 4.0 * tan10, 4);
    expect(rightBounds.wallBaseHeight).toBeCloseTo(2.4, 4);

    // Front wall goes left->right (high->low), back wall goes right->left (low->high)
    const frontLen = dimensions.width + thickness;
    const frontStart = getOuterWallHeightAt({ id: 'wall-front', thickness }, 0, frontLen, 0, 1, dimensions, roof);
    const frontEnd = getOuterWallHeightAt({ id: 'wall-front', thickness }, frontLen, frontLen, 0, 1, dimensions, roof);
    const backStart = getOuterWallHeightAt({ id: 'wall-back', thickness }, 0, frontLen, 0, 1, dimensions, roof);
    const backEnd = getOuterWallHeightAt({ id: 'wall-back', thickness }, frontLen, frontLen, 0, 1, dimensions, roof);

    expect(frontStart).toBeCloseTo(2.4 + frontLen * tan10, 4);
    expect(frontEnd).toBeCloseTo(2.4, 4);
    expect(backStart).toBeCloseTo(2.4, 4);
    expect(backEnd).toBeCloseTo(2.4 + frontLen * tan10, 4);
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
});

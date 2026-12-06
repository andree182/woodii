import { describe, it, expect } from './testUtils';
import {
  COLLAR_TIE_HEIGHT,
  RAFTER_HEIGHT,
  SHINGLE_THICKNESS,
  computeCollarTieSpec,
  computeRoofEnvelope,
  computeRoofExteriorPlacement,
  computeShingleRows,
  generateRoof,
} from '../roofGenerator';
import { generateFloorJoists } from '../floorGenerator';
import { generateFraming } from '../../framingEngine';
import { calculateCoversBOM, calculateOverlappedPieces } from '../../coversCalculator';
import { DEMO_PROJECTS } from '../../demos';
import { generateWallSVGString, getWallMemberDetails } from '../../../components/sidebar/bom/bomUtils';
import { ProjectState } from '../../../types';
import { createOuterWalls } from '../../../store';
import {
  DEFAULT_INSULATION_CONFIG,
  DEFAULT_ROOF_COVERS,
  getTotalBuildingWallHeight,
  subtractOpeningsFromRect,
} from '../../wallGeometry';

function makeState(overrides?: Partial<ProjectState>): ProjectState {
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
      gableOverhang: 0.3,
      collarTieHeight: 0.6,
      thickness: 0.2,
      constructionWidth: 0.1,
    },
    foundation: { type: 'slab' },
    wallLayers,
    wallPreset: 'custom',
    structuralConfig: { wallBlocking: false, floorBlocking: true, showDimensionsOnDrag: true },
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
    roofCovers: DEFAULT_ROOF_COVERS,
    insulation: DEFAULT_INSULATION_CONFIG,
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

describe('Issues Verification Suite', () => {
  it('Issue 1: supports independent eave (X) and gable (Z) roof overhangs', () => {
    const base = makeState();
    base.roof = { ...base.roof, overhang: 0.6, gableOverhang: 0.15 };

    const members = generateRoof(base);
    const ridge = members.find((m) => m.id === 'roof-ridge-beam')!;
    const rightRafter = members.find((m) => m.id.includes('roof-rafter-saddle-right'))!;

    const gableT = base.roofCovers.gableThickness;
    const expectedRidgeLen = base.dimensions.depth + 0.15 * 2 - gableT * 2;
    expect(ridge.size[2]).toBeCloseTo(expectedRidgeLen, 4);

    const angleRad = (25 * Math.PI) / 180;
    const halfGableW = base.dimensions.width / 2 + 0.15 * 0.5;
    const expectedSlopeLen = (halfGableW + 0.6 - 0.02) / Math.cos(angleRad);
    expect(rightRafter.size[0]).toBeCloseTo(expectedSlopeLen, 4);
  });

  it('Issues 2 & 3: shingles never cross ridge X=0 or overhang past roof eave plumb cut', () => {
    const wallThickness = 0.15;
    const halfGableW = 4.0 / 2 + wallThickness / 2;
    const eaveOverhang = 0.35;
    const halfRoofW = halfGableW + eaveOverhang;

    for (const deg of [10, 25, 40]) {
      const angleRad = (deg * Math.PI) / 180;
      const slopeL = halfRoofW / Math.cos(angleRad);

      for (const baseHeight of [0.14 + 0.2, 0.14 + 0.015]) {
        const rows = computeShingleRows(slopeL, baseHeight, angleRad, 0.33, 0.145, false);
        expect(rows.length).toBeGreaterThan(2);

        for (const row of rows) {
          const halfH = row.lengthAlongSlope / 2;
          const halfT = SHINGLE_THICKNESS / 2;
          const cosT = Math.cos(row.tiltAngle);
          const sinT = Math.sin(row.tiltAngle);

          // Check all 4 local corners of the shingle box in world coordinates on right slope
          const localCorners: [number, number][] = [
            [-halfH, -halfT],
            [-halfH, halfT],
            [halfH, -halfT],
            [halfH, halfT],
          ];

          for (const [dx, dy] of localCorners) {
            const lx = row.centerX + dx * cosT - dy * sinT;
            const ly = row.centerY + dx * sinT + dy * cosT;
            // Right slope world X: lx * cos(angleRad) + ly * sin(angleRad)
            const worldX = lx * Math.cos(angleRad) + ly * Math.sin(angleRad);

            if (worldX < -0.001) {
              throw new Error(`Ridge crossing at ${deg}° row ${row.rowIndex}: worldX=${worldX}`);
            }
            if (worldX > halfRoofW + 0.001) {
              throw new Error(`Eave overhang at ${deg}° row ${row.rowIndex}: worldX=${worldX} > ${halfRoofW}`);
            }
          }
        }
      }
    }
  });

  it('Issues 4 & 5: collar ties have full rafter overlap, respect custom height, and never stick out below 13°', () => {
    const halfGableW = 4.0 / 2 + 0.15 / 2;

    // 1. Standard 25° pitch: collar tie must extend into the rafter body (>= 10cm overlap) without protruding
    for (const deg of [5, 10, 12, 13, 20, 25, 40]) {
      const angleRad = (deg * Math.PI) / 180;
      const spec = computeCollarTieSpec(halfGableW, angleRad, 0.6);
      expect(spec).toBeDefined();

      const halfSpan = spec!.collarWidth / 2;
      const tieTopY = spec!.heightAbovePlate + COLLAR_TIE_HEIGHT / 2;
      const rafterTopAtEnd = (halfGableW - halfSpan) * Math.tan(angleRad) + RAFTER_HEIGHT / Math.cos(angleRad);
      const rafterInnerX = halfGableW - spec!.heightAbovePlate / Math.tan(angleRad);

      // Must NOT protrude through the roof top plane
      if (tieTopY > rafterTopAtEnd + 0.0001) {
        throw new Error(`Collar tie protrudes through roof at ${deg}°: tieTopY=${tieTopY} > rafterTop=${rafterTopAtEnd}`);
      }
      // Must NOT protrude past outer wall
      if (halfSpan > halfGableW + 0.0001) {
        throw new Error(`Collar tie exceeds wall width at ${deg}°`);
      }
      // Must overlap onto each rafter so it can actually be nailed/bolted
      const overlap = halfSpan - rafterInnerX;
      expect(overlap).toBeGreaterThan(0.08);
    }

    // 2. Low pitch (< 13°): requested 0.6m must be automatically clamped down inside attic
    const lowPitchSpec = computeCollarTieSpec(halfGableW, (10 * Math.PI) / 180, 0.6)!;
    expect(lowPitchSpec.heightAbovePlate).toBeCloseTo(lowPitchSpec.maxValidHeight, 4);
    if (lowPitchSpec.heightAbovePlate >= 0.4) {
      throw new Error(`Expected low-pitch collar tie height < 0.4m, got ${lowPitchSpec.heightAbovePlate}`);
    }

    // 3. Custom collarTieHeight in generateRoof moves tie vertically and adjusts span
    const sLow = makeState();
    sLow.roof = { ...sLow.roof, inclination: 30, collarTieHeight: 0.35 };
    const sHigh = makeState();
    sHigh.roof = { ...sHigh.roof, inclination: 30, collarTieHeight: 0.75 };

    const tieLow = generateRoof(sLow).find((m) => m.id.includes('roof-collar-tie'))!;
    const tieHigh = generateRoof(sHigh).find((m) => m.id.includes('roof-collar-tie'))!;
    expect(tieHigh.position[1] - tieLow.position[1]).toBeCloseTo(0.4, 4);
    expect(tieLow.size[0]).toBeGreaterThan(tieHigh.size[0]);
  });

  it('Issue 6: frames floor openings on all 4 sides with flush rim-to-rim trimmers and headers', () => {
    const state = makeState();
    const opening = { x: 0.35, z: 0.15, width: 1.0, depth: 1.2 };
    state.floors[0].floorOpening = opening;

    const joists = generateFloorJoists(state).filter(
      (m) => m.id.includes('-0') || m.id.endsWith('-0')
    );

    const leftTrimmer = joists.find((m) => m.id === 'floor-trimmer-left-0')!;
    const rightTrimmer = joists.find((m) => m.id === 'floor-trimmer-right-0')!;
    const frontHeader = joists.find((m) => m.id === 'floor-header-front-0')!;
    const backHeader = joists.find((m) => m.id === 'floor-header-back-0')!;

    expect(leftTrimmer).toBeDefined();
    expect(rightTrimmer).toBeDefined();
    expect(frontHeader).toBeDefined();
    expect(backHeader).toBeDefined();

    // Inner faces of left/right trimmers must sit flush with opening edges and header ends
    const leftTrimmerInnerX = leftTrimmer.position[0] + leftTrimmer.size[0] / 2;
    const rightTrimmerInnerX = rightTrimmer.position[0] - rightTrimmer.size[0] / 2;
    const headerLeftX = frontHeader.position[0] - frontHeader.size[0] / 2;
    const headerRightX = frontHeader.position[0] + frontHeader.size[0] / 2;

    expect(leftTrimmerInnerX).toBeCloseTo(opening.x - opening.width / 2, 4);
    expect(rightTrimmerInnerX).toBeCloseTo(opening.x + opening.width / 2, 4);
    expect(headerLeftX).toBeCloseTo(leftTrimmerInnerX, 4);
    expect(headerRightX).toBeCloseTo(rightTrimmerInnerX, 4);

    // Trimmers must span full distance between front and back rim joists
    const rimFront = joists.find((m) => m.id === 'floor-rim-front-0')!;
    const rimBack = joists.find((m) => m.id === 'floor-rim-back-0')!;
    const expectedSpan = (rimFront.position[2] - rimFront.size[2] / 2) - (rimBack.position[2] + rimBack.size[2] / 2);
    expect(leftTrimmer.size[2]).toBeCloseTo(expectedSpan, 4);
    expect(rightTrimmer.size[2]).toBeCloseTo(expectedSpan, 4);

    // No uncut regular joist may pass inside the opening X bounds
    const uncutRegular = joists.filter(
      (m) => m.id.startsWith('floor-joist-0-') && !m.id.endsWith('-front') && !m.id.endsWith('-back')
    );
    for (const j of uncutRegular) {
      if (j.position[0] > leftTrimmerInnerX && j.position[0] < rightTrimmerInnerX) {
        throw new Error(`Uncut joist ${j.id} passes through opening at x=${j.position[0]}`);
      }
    }
  });

  it('Issue 7: calculates Rockwool insulation sheets, packs, and volume across enabled zones', () => {
    const state = makeState();
    state.floors[0].floorOpening = { x: 0, z: 0, width: 1.0, depth: 1.0 };
    state.insulation = {
      material: 'rockwool',
      sheetWidth: 0.6,
      sheetLength: 1.0,
      sheetsPerPack: 6,
      insulateWalls: true,
      insulateRoof: true,
      insulateFloor: true,
      insulatePartitions: false,
    };

    const bom = calculateCoversBOM(state);
    expect(bom.insulation.zones.length).toBe(3);

    const floorZone = bom.insulation.zones.find((z) => z.zone.includes('Ground Floor'))!;
    // 4.0 * 3.0 - 1.0 * 1.0 = 11.0 m²
    expect(floorZone.netArea).toBeCloseTo(11.0, 4);
    expect(floorZone.thicknessMm).toBe(140);
    // ceil((11 / 0.6) * 1.05) = ceil(19.25) = 20 sheets -> ceil(20 / 6) = 4 packs
    expect(floorZone.sheets).toBe(20);
    expect(floorZone.packs).toBe(4);
    expect(floorZone.volumeM3).toBeCloseTo(11.0 * 0.14, 4);

    expect(bom.totals.insulationSheets).toBeGreaterThan(20);
    expect(bom.totals.insulationPacks).toBeGreaterThan(3);

    // Disabling insulation yields 0 sheets and 0 zones
    state.insulation = { ...state.insulation, material: 'none' };
    const noneBom = calculateCoversBOM(state);
    expect(noneBom.insulation.zones.length).toBe(0);
    expect(noneBom.totals.insulationSheets).toBe(0);
  });

  it('generates gable overhang ladder blocking and eave blocking flush between rafters for both saddle and flat roofs', () => {
    for (const roofType of ['saddle', 'flat'] as const) {
      const state = makeState();
      state.roof = { ...state.roof, type: roofType, inclination: 20, overhang: 0.3, gableOverhang: 0.4 };
      const members = generateRoof(state);

      const overhangBlocks = members.filter((m) => m.id.includes('roof-blocking-overhang'));
      const eaveBlocks = members.filter((m) => m.id.includes('roof-blocking-eave'));

      expect(overhangBlocks.length).toBeGreaterThan(3);
      expect(eaveBlocks.length).toBeGreaterThan(2);

      // Verify front overhang block fits strictly between frontWallZ (+1.5) and frontFlyZ without overlap
      const frontBlock = overhangBlocks.find((m) => m.id.includes('-front-'))!;
      expect(frontBlock).toBeDefined();
      const frontWallZ = state.dimensions.depth / 2;
      const gableT = state.roofCovers.gableThickness;
      const frontFlyZ = frontWallZ + 0.4 - gableT - 0.02;
      expect(frontBlock.position[2] - frontBlock.size[2] / 2).toBeCloseTo(frontWallZ + 0.02, 4);
      expect(frontBlock.position[2] + frontBlock.size[2] / 2).toBeCloseTo(frontFlyZ - 0.02, 4);
    }
  });

  it('supports saddle roof attic and sturdy_attic framing styles with empty middle room and non-protruding diagonals', () => {
    const base = makeState();
    base.roof = {
      ...base.roof,
      type: 'saddle',
      inclination: 35,
      collarTieHeight: 0.9,
      saddleStyle: 'attic',
      atticWidthRatio: 0.5,
    };

    const atticMembers = generateRoof(base);
    const atticStuds = atticMembers.filter((m) => m.id.includes('roof-attic-stud'));
    const atticCollar = atticMembers.filter((m) => m.id.includes('roof-collar-tie'));
    const atticDiags = atticMembers.filter((m) => m.id.includes('roof-attic-diag'));
    expect(atticStuds.length).toBeGreaterThan(0);
    expect(atticStuds.length % 2).toBe(0);
    expect(atticCollar.length).toBeGreaterThan(0);
    expect(atticDiags.length).toBe(0);

    // Sturdy attic adds diagonal supports in the outer side triangles (outside the attic room)
    const sturdy = makeState();
    sturdy.roof = { ...base.roof, saddleStyle: 'sturdy_attic' };
    const sturdyMembers = generateRoof(sturdy);
    const sturdyDiags = sturdyMembers.filter((m) => m.id.includes('roof-attic-diag'));
    expect(sturdyDiags.length).toBe(atticStuds.length);

    const halfGableW = sturdy.dimensions.width / 2 + 0.15 / 2;
    const angleRad = (35 * Math.PI) / 180;
    const topElev = getTotalBuildingWallHeight(sturdy.floors, sturdy.dimensions, sturdy.structuralConfig);
    const atticHalfW = halfGableW * 0.5;

    for (const d of sturdyDiags) {
      // Must stay outside the empty rectangular attic room [-atticHalfW, +atticHalfW]
      expect(Math.abs(d.position[0])).toBeGreaterThan(atticHalfW);
      expect(d.profilePoints).toBeDefined();
      // Single clean miter cut on vertical stud + single clean cut deep in rafter = exactly 4 vertices (no 2-cut notch!)
      expect(d.profilePoints!.length).toBe(4);

      const c = Math.cos(d.rotation[2]);
      const s = Math.sin(d.rotation[2]);
      const studOuterAbsX = atticHalfW + 0.09 / 2;
      let hasCornerContact = false;
      let studFaceVertices = 0;
      let minClearanceToRoofTop = Infinity;
      for (const [lx, ly] of d.profilePoints!) {
        const wx = d.position[0] + lx * c - ly * s;
        const wy = d.position[1] + lx * s + ly * c;
        const distStud = Math.abs(Math.abs(wx) - studOuterAbsX);
        const distFloor = Math.abs(wy - topElev);
        if (distStud < 0.002) studFaceVertices++;
        if (distStud < 0.002 && distFloor < 0.002) hasCornerContact = true;
        const roofTop = topElev + (halfGableW - Math.abs(wx)) * Math.tan(angleRad) + RAFTER_HEIGHT / Math.cos(angleRad);
        minClearanceToRoofTop = Math.min(minClearanceToRoofTop, roofTop - wy);
        if (Math.abs(wx) < studOuterAbsX - 0.002) {
          throw new Error(`Sturdy attic diagonal ${d.id} overlaps vertical stud: |wx|=${Math.abs(wx)} < ${studOuterAbsX}`);
        }
        if (wy < topElev - 0.002) {
          throw new Error(`Sturdy attic diagonal ${d.id} drops below attic floor: ${wy} < ${topElev}`);
        }
        if (wy > roofTop + 0.002) {
          throw new Error(`Sturdy attic diagonal ${d.id} protrudes through roof: ${wy} > ${roofTop}`);
        }
      }
      // Single straight cut along vertical stud face (2 vertices) touching bottom corner, and deep into rafter (~1cm below top)
      expect(studFaceVertices).toBe(2);
      expect(hasCornerContact).toBe(true);
      expect(minClearanceToRoofTop).toBeCloseTo(0.01, 2);
    }
  });

  it('supports flat roof empty and monopitch truss styles with opposite-slope diagonals between consecutive studs', () => {
    const emptyState = makeState();
    emptyState.roof = { ...emptyState.roof, type: 'flat', inclination: 12, flatStyle: 'empty' };
    const emptyMembers = generateRoof(emptyState);
    expect(emptyMembers.filter((m) => m.id.includes('monopitch')).length).toBe(0);

    const monoState = makeState();
    monoState.roof = { ...monoState.roof, type: 'flat', inclination: 12, flatStyle: 'monopitch', monopitchStudCount: 4 };
    const monoMembers = generateRoof(monoState);

    const studs = monoMembers.filter((m) => m.id.includes('roof-monopitch-stud'));
    const diags = monoMembers.filter((m) => m.id.includes('roof-monopitch-diag'));
    expect(studs.length).toBeGreaterThan(0);
    expect(diags.length).toBeGreaterThan(0);

    // Group by internal rafter index: each internal rafter has 4 studs and 3 diagonals (1 between each pair)
    const firstStudId = studs[0].id;
    const rafterIdx = firstStudId.split('-')[3];
    const studsOnOne = studs.filter((m) => m.id.startsWith(`roof-monopitch-stud-${rafterIdx}-`));
    const diagsOnOne = diags.filter((m) => m.id.startsWith(`roof-monopitch-diag-${rafterIdx}-`));
    expect(studsOnOne.length).toBe(4);
    expect(diagsOnOne.length).toBe(3);

    const halfGableW = monoState.dimensions.width / 2 + 0.15 / 2;
    const angleRad = (12 * Math.PI) / 180;
    const topElev = getTotalBuildingWallHeight(monoState.floors, monoState.dimensions, monoState.structuralConfig);

    // Flat roof slopes DOWN left-to-right (-angleRad); monopitch diagonals must slope UP left-to-right (+angle > 0)
    // and be miter-cut flush against both adjacent vertical studs!
    const sortedStuds = [...studsOnOne].sort((a, b) => a.position[0] - b.position[0]);
    diagsOnOne.forEach((d, k) => {
      expect(d.rotation[2]).toBeGreaterThan(0);
      expect(d.profilePoints).toBeDefined();
      const c = Math.cos(d.rotation[2]);
      const s = Math.sin(d.rotation[2]);
      const leftFace = sortedStuds[k].position[0] + sortedStuds[k].size[0] / 2;
      const rightFace = sortedStuds[k + 1].position[0] - sortedStuds[k + 1].size[0] / 2;
      let leftFaceVertices = 0;
      let rightFaceVertices = 0;
      for (const [lx, ly] of d.profilePoints!) {
        const wx = d.position[0] + lx * c - ly * s;
        const wy = d.position[1] + lx * s + ly * c;
        if (Math.abs(wx - leftFace) < 0.002) leftFaceVertices++;
        if (Math.abs(wx - rightFace) < 0.002) rightFaceVertices++;
        const roofTop = topElev + (halfGableW - wx) * Math.tan(angleRad) + RAFTER_HEIGHT / Math.cos(angleRad);
        if (wx < leftFace - 0.002 || wx > rightFace + 0.002) {
          throw new Error(`Monopitch diagonal ${d.id} overlaps studs: wx=${wx} vs [${leftFace}, ${rightFace}]`);
        }
        if (wy < topElev - 0.002 || wy > roofTop + 0.002) {
          throw new Error(`Monopitch diagonal ${d.id} out of bounds: wy=${wy} vs [${topElev}, ${roofTop}]`);
        }
      }
      expect(leftFaceVertices).toBeGreaterThan(1);
      expect(rightFaceVertices).toBeGreaterThan(1);
    });
  });

  it('computes roof flashing pieces accurately with overlap joints for saddle and flat roofs', () => {
    // Boundary verification: 4.0m edge with 2.0m strips needs 2 pieces at 0m overlap,
    // but 3 pieces when 0.10m overlap is required (2 pieces only cover 3.90m).
    expect(calculateOverlappedPieces(4.0, 2.0, 0).pieces).toBe(2);
    expect(calculateOverlappedPieces(3.9, 2.0, 0.10).pieces).toBe(2);
    expect(calculateOverlappedPieces(3.9, 2.0, 0.10).joints).toBe(1);
    const fourWithOverlap = calculateOverlappedPieces(4.0, 2.0, 0.10);
    expect(fourWithOverlap.pieces).toBe(3);
    expect(fourWithOverlap.joints).toBe(2);
    expect(fourWithOverlap.overlapMeters).toBeCloseTo(0.20, 4);

    // Disabled by default -> all flashing totals zero
    const disabledBom = calculateCoversBOM(makeState());
    expect(disabledBom.flashing.material).toBe('none');
    expect(disabledBom.flashing.totalPieces).toBe(0);
    expect(disabledBom.totals.flashingPieces).toBe(0);

    // Saddle roof with depth=3.5m, gableOverhang=0.25m -> roofDepth=4.0m per eave
    const saddleState = makeState({
      dimensions: { width: 4.0, depth: 3.5, heightPerFloor: 2.6 },
    });
    saddleState.roof = { ...saddleState.roof, type: 'saddle', inclination: 30, overhang: 0.3, gableOverhang: 0.25 };
    saddleState.roofCovers = {
      ...DEFAULT_ROOF_COVERS,
      flashingMaterial: 'steel',
      flashingPieceLength: 2.0,
      flashingOverlap: 0.10,
      flashingWidth: 0.12,
    };

    const saddleBom = calculateCoversBOM(saddleState);
    // 2 eaves × 4.0m = 8.0m net -> 3 pieces per eave = 6 eave pieces
    expect(saddleBom.flashing.eaveNetMeters).toBeCloseTo(8.0, 3);
    expect(saddleBom.flashing.eavePieces).toBe(6);
    // 4 gable slopes (each ~2.74m -> 2 pieces per slope = 8 gable pieces)
    expect(saddleBom.flashing.gablePieces).toBe(8);
    expect(saddleBom.flashing.totalPieces).toBe(14);
    expect(saddleBom.flashing.overlapJoints).toBe(8);
    expect(saddleBom.flashing.totalOverlapMeters).toBeCloseTo(0.80, 4);
    expect(saddleBom.flashing.totalPurchasedMeters).toBeCloseTo(28.0, 3);
    expect(saddleBom.totals.flashingPieces).toBe(14);

    // Flat roof: 1 low eave drip edge (4.0m -> 3 pcs), 2 gable slopes + 1 high-edge cap
    const flatState = makeState({
      dimensions: { width: 4.0, depth: 3.5, heightPerFloor: 2.6 },
    });
    flatState.roof = { ...flatState.roof, type: 'flat', inclination: 10, overhang: 0.3, gableOverhang: 0.25 };
    flatState.roofCovers = {
      ...DEFAULT_ROOF_COVERS,
      flashingMaterial: 'aluminum',
      flashingPieceLength: 2.0,
      flashingOverlap: 0.10,
    };
    const flatBom = calculateCoversBOM(flatState);
    expect(flatBom.flashing.eaveNetMeters).toBeCloseTo(4.0, 3);
    expect(flatBom.flashing.eavePieces).toBe(3);
    expect(flatBom.flashing.gableNetMeters).toBeGreaterThan(4.0);
    expect(flatBom.flashing.totalPieces).toBeGreaterThan(flatBom.flashing.eavePieces);
  });

  it('computes rain gutters, brackets, end caps, and downspouts for saddle (2 eaves) vs flat (1 low eave)', () => {
    // Disabled -> zeroes
    const disabledBom = calculateCoversBOM(makeState());
    expect(disabledBom.gutters.gutterRuns).toBe(0);
    expect(disabledBom.gutters.gutterSections).toBe(0);
    expect(disabledBom.gutters.downspoutCount).toBe(0);

    // Saddle roof: 2 gutter runs along roofDepth = 3.5m -> 2 sections of 3.0m per run = 4 sections total
    const saddleState = makeState({
      dimensions: { width: 4.0, depth: 3.0, heightPerFloor: 2.6 },
    });
    saddleState.roof = { ...saddleState.roof, type: 'saddle', inclination: 30, overhang: 0.3, gableOverhang: 0.25 };
    saddleState.roofCovers = {
      ...DEFAULT_ROOF_COVERS,
      gutterMaterial: 'steel',
      gutterDiameter: 0.125,
      gutterSectionLength: 3.0,
      downspoutDiameter: 0.08,
    };
    const saddleBom = calculateCoversBOM(saddleState);
    expect(saddleBom.gutters.gutterRuns).toBe(2);
    expect(saddleBom.gutters.gutterMeters).toBeCloseTo(7.0, 3);
    expect(saddleBom.gutters.gutterSections).toBe(4);
    expect(saddleBom.gutters.gutterConnectors).toBe(2);
    expect(saddleBom.gutters.endCaps).toBe(4);
    expect(saddleBom.gutters.outlets).toBe(2);
    expect(saddleBom.gutters.downspoutCount).toBe(2);
    expect(saddleBom.gutters.gutterBrackets).toBe(2 * (Math.ceil(3.5 / 0.6) + 1));
    expect(saddleBom.gutters.downspoutElbows).toBe(6); // 3 per downspout (2 swan-neck + 1 shoe)
    expect(saddleBom.gutters.downspoutMeters).toBeGreaterThan(5.0);

    // Taller wall height increases downspout pipe meters
    const tallSaddleState = makeState({
      dimensions: { width: 4.0, depth: 3.0, heightPerFloor: 3.6 },
    });
    tallSaddleState.roof = { ...saddleState.roof };
    tallSaddleState.roofCovers = { ...saddleState.roofCovers };
    const tallBom = calculateCoversBOM(tallSaddleState);
    expect(tallBom.gutters.downspoutMeters - saddleBom.gutters.downspoutMeters).toBeCloseTo(2.0, 2);

    // Flat roof: gutter only along low (right) eave -> 1 run, 2 end caps, 1 downspout
    const flatState = makeState({
      dimensions: { width: 4.0, depth: 3.0, heightPerFloor: 2.6 },
    });
    flatState.roof = { ...flatState.roof, type: 'flat', inclination: 10, overhang: 0.3, gableOverhang: 0.25 };
    flatState.roofCovers = { ...saddleState.roofCovers, gutterMaterial: 'pvc' };
    const flatBom = calculateCoversBOM(flatState);
    expect(flatBom.gutters.gutterRuns).toBe(1);
    expect(flatBom.gutters.gutterMeters).toBeCloseTo(3.5, 3);
    expect(flatBom.gutters.endCaps).toBe(2);
    expect(flatBom.gutters.downspoutCount).toBe(1);
    expect(flatBom.gutters.outlets).toBe(1);
  });

  it('provides valid 5x3.5 flat/saddle, 6x6 house, and 2m-loft tiny house sample projects', () => {
    expect(DEMO_PROJECTS.cabin_5x35_flat).toBeDefined();
    expect(DEMO_PROJECTS.cabin_5x35_saddle).toBeDefined();
    expect(DEMO_PROJECTS.cabin_35x5_flat).toBeDefined();
    expect(DEMO_PROJECTS.cabin_35x5_saddle).toBeDefined();
    expect(DEMO_PROJECTS.complete_house_6x6).toBeDefined();
    expect(DEMO_PROJECTS.tiny_house).toBeDefined();

    // 5x3.5 flat: no top/attic floor (and 90°-rotated 3.5x5 counterpart)
    expect(DEMO_PROJECTS.cabin_5x35_flat.project.dimensions.width).toBe(5.0);
    expect(DEMO_PROJECTS.cabin_5x35_flat.project.dimensions.depth).toBe(3.5);
    expect(DEMO_PROJECTS.cabin_5x35_flat.project.roof.type).toBe('flat');
    expect(DEMO_PROJECTS.cabin_5x35_flat.project.roof.hasRoofFloor).toBe(false);
    expect(DEMO_PROJECTS.cabin_35x5_flat.project.dimensions.width).toBe(3.5);
    expect(DEMO_PROJECTS.cabin_35x5_flat.project.dimensions.depth).toBe(5.0);
    expect(DEMO_PROJECTS.cabin_35x5_flat.project.roof.type).toBe('flat');
    expect(DEMO_PROJECTS.cabin_35x5_flat.project.roof.hasRoofFloor).toBe(false);

    // 5x3.5 saddle: with top/attic floor (and 90°-rotated 3.5x5 counterpart)
    expect(DEMO_PROJECTS.cabin_5x35_saddle.project.dimensions.width).toBe(5.0);
    expect(DEMO_PROJECTS.cabin_5x35_saddle.project.dimensions.depth).toBe(3.5);
    expect(DEMO_PROJECTS.cabin_5x35_saddle.project.roof.type).toBe('saddle');
    expect(DEMO_PROJECTS.cabin_5x35_saddle.project.roof.hasRoofFloor).toBe(true);
    expect(DEMO_PROJECTS.cabin_35x5_saddle.project.dimensions.width).toBe(3.5);
    expect(DEMO_PROJECTS.cabin_35x5_saddle.project.dimensions.depth).toBe(5.0);
    expect(DEMO_PROJECTS.cabin_35x5_saddle.project.roof.type).toBe('saddle');
    expect(DEMO_PROJECTS.cabin_35x5_saddle.project.roof.hasRoofFloor).toBe(true);

    // 6x6 complete house: 2 floors with inner rooms and 2nd-floor staircase opening on floor-1
    const house = DEMO_PROJECTS.complete_house_6x6.project;
    expect(house.dimensions.width).toBe(6.0);
    expect(house.dimensions.depth).toBe(6.0);
    expect(house.floors.length).toBe(2);
    expect(house.floors[0].floorOpening).toBe(undefined);
    expect(house.floors[1].floorOpening).toBeDefined();
    expect((house.floors[0].internalWalls || []).length).toBeGreaterThan(1);
    expect((house.floors[1].internalWalls || []).length).toBeGreaterThan(2);

    // Adjusted tiny house: 2m sleeping top floor + staircase opening on floor-1 + generous windows
    const tiny = DEMO_PROJECTS.tiny_house.project;
    expect(tiny.floors.length).toBe(2);
    expect(tiny.floors[0].floorOpening).toBe(undefined);
    expect(tiny.floors[1].floorOpening).toBeDefined();
    expect(tiny.floors[1].height).toBe(2.0);
    const tinyWindows = tiny.floors
      .flatMap((f) => f.walls)
      .flatMap((w) => w.subObjects)
      .filter((s) => s.type === 'window');
    expect(tinyWindows.length).toBeGreaterThan(9);

    // Every demo project must generate valid framing and BOM with no NaNs
    for (const [key, { project }] of Object.entries(DEMO_PROJECTS)) {
      const fullState: ProjectState = {
        ...makeState(),
        ...project,
        roofCovers: project.roofCovers ?? DEFAULT_ROOF_COVERS,
      };
      const members = generateFraming(fullState);
      expect(members.length).toBeGreaterThan(20);
      for (const m of members) {
        if (m.position.some((v) => Number.isNaN(v)) || m.size.some((v) => Number.isNaN(v) || v <= 0)) {
          throw new Error(`Demo "${key}" produced invalid member ${m.id}`);
        }
      }
      const bom = calculateCoversBOM(fullState);
      expect(bom.roof.roofArea).toBeGreaterThan(0);

      if (key === 'cabin_5x35_flat' || key === 'cabin_35x5_flat') {
        expect(members.filter((m) => m.floorId === 'floor-roof').length).toBe(0);
      }
      if (key === 'cabin_5x35_saddle' || key === 'cabin_35x5_saddle') {
        expect(members.filter((m) => m.floorId === 'floor-roof').length).toBeGreaterThan(0);
      }
    }
  });

  it('keeps flat-roof shingle rows parallel to rafters without cumulative upper-slope lift', () => {
    const angleRad = (6 * Math.PI) / 180;
    const baseHeight = RAFTER_HEIGHT + 0.015 + 0.003;
    const slopeLength = 6.2; // >40 shingle rows on a wide flat roof
    const rows = computeShingleRows(slopeLength, baseHeight, angleRad, 0.33, 0.145, false);

    expect(rows.length).toBeGreaterThan(35);
    const firstRow = rows[0];
    const lastFullRow = rows[rows.length - 2];

    // Uphill edge of EVERY row must sit flush on baseHeight (+0.5mm alternating stagger), never drifting upward
    for (const row of rows) {
      const uphillBottomY =
        row.centerY - (row.lengthAlongSlope / 2) * Math.sin(row.tiltAngle) - (SHINGLE_THICKNESS / 2) * Math.cos(row.tiltAngle);
      expect(uphillBottomY).toBeCloseTo(baseHeight + (row.rowIndex % 2) * 0.0005, 4);
    }
    expect(lastFullRow.centerY).toBeCloseTo(firstRow.centerY + (lastFullRow.rowIndex % 2) * 0.0005, 4);
  });

  it('keeps roof dimensions, fascia, and rain gutter positions identical between solid and sheathing views and aligned with BOM', () => {
    for (const roofType of ['saddle', 'flat'] as const) {
      const base = makeState({ dimensions: { width: 5.0, depth: 3.5, heightPerFloor: 2.5 } });
      base.roof = { ...base.roof, type: roofType, inclination: roofType === 'flat' ? 8 : 35, overhang: 0.35, gableOverhang: 0.25 };
      base.roofCovers = {
        ...DEFAULT_ROOF_COVERS,
        fasciaMaterial: 'wood_board',
        fasciaThickness: 0.02,
        fasciaHeight: 0.18,
        flashingMaterial: 'steel',
        gutterMaterial: 'steel',
      };

      const envelope = computeRoofEnvelope(base);
      const solidPlacement = computeRoofExteriorPlacement(envelope, base.roofCovers, roofType, 'solid');
      const sheathingPlacement = computeRoofExteriorPlacement(envelope, base.roofCovers, roofType, 'sheathing');
      const seeThroughPlacement = computeRoofExteriorPlacement(envelope, base.roofCovers, roofType, 'seeThrough');

      // Renderer fascia & gutter placements must be strictly identical across solid and sheathing modes
      expect(solidPlacement.fasciaBoards.length).toBe(2);
      expect(sheathingPlacement.fasciaBoards.length).toBe(2);
      solidPlacement.fasciaBoards.forEach((b, idx) => {
        const other = sheathingPlacement.fasciaBoards[idx];
        expect(b.key).toBe(other.key);
        expect(b.position[0]).toBeCloseTo(other.position[0], 6);
        expect(b.position[1]).toBeCloseTo(other.position[1], 6);
        expect(b.position[2]).toBeCloseTo(other.position[2], 6);
        expect(b.size[0]).toBeCloseTo(other.size[0], 6);
        expect(b.size[1]).toBeCloseTo(other.size[1], 6);
        expect(b.size[2]).toBeCloseTo(other.size[2], 6);
      });

      const expectedRuns = roofType === 'saddle' ? 2 : 1;
      expect(solidPlacement.gutterRuns.length).toBe(expectedRuns);
      expect(sheathingPlacement.gutterRuns.length).toBe(expectedRuns);
      solidPlacement.gutterRuns.forEach((g, idx) => {
        const other = sheathingPlacement.gutterRuns[idx];
        expect(g.gutterX).toBeCloseTo(other.gutterX, 6);
        expect(g.gutterRimY).toBeCloseTo(other.gutterRimY, 6);
        expect(g.gutterBottomY).toBeCloseTo(other.gutterBottomY, 6);
        expect(g.gutterLen).toBeCloseTo(other.gutterLen, 6);
      });

      // Hidden in seeThrough mode
      expect(seeThroughPlacement.fasciaBoards.length).toBe(0);
      expect(seeThroughPlacement.gutterRuns.length).toBe(0);

      // BOM downspout meters must match the exact shared envelope gutter height & horizontal return
      const bom = calculateCoversBOM(base);
      const expectedVertical = Math.max(0.5, Math.max(0.5, envelope.gutterBottomYRight) - envelope.gutterShoeY);
      const expectedHoriz = Math.max(0, envelope.gutterX - envelope.halfGableWidth);
      const expectedPerRun = expectedVertical + (expectedHoriz > 0.03 ? expectedHoriz * Math.SQRT2 : 0);
      expect(bom.gutters.downspoutMeters).toBeCloseTo(expectedRuns * expectedPerRun, 5);
    }
  });

  it('splits sheathing boards cleanly around windows and doors leaving zero bands inside openings', () => {
    const windowOpening = { xStart: 1.5, xEnd: 2.7, yStart: 0.85, yEnd: 2.0 };
    const doorOpening = { xStart: 0.4, xEnd: 1.3, yStart: 0.0, yEnd: 2.0 };

    // Narrow horizontal rhombus board passing across both door and window
    const boardPieces = subtractOpeningsFromRect(
      { xStart: 0.0, xEnd: 4.0, yStart: 1.0, yEnd: 1.09 },
      [doorOpening, windowOpening]
    );
    expect(boardPieces.length).toBe(3);
    expect(boardPieces[0].xStart).toBeCloseTo(0.0, 4);
    expect(boardPieces[0].xEnd).toBeCloseTo(0.4, 4);
    expect(boardPieces[1].xStart).toBeCloseTo(1.3, 4);
    expect(boardPieces[1].xEnd).toBeCloseTo(1.5, 4);
    expect(boardPieces[2].xStart).toBeCloseTo(2.7, 4);
    expect(boardPieces[2].xEnd).toBeCloseTo(4.0, 4);

    // Tall OSB sheet (1.25m) spanning the window leaves sill apron underneath and nothing inside the window
    const osbPieces = subtractOpeningsFromRect(
      { xStart: 0.0, xEnd: 2.5, yStart: 0.0, yEnd: 1.25 },
      [windowOpening]
    );
    expect(osbPieces.length).toBe(2);
    // Left full-height piece [0, 1.5] x [0, 1.25]
    expect(osbPieces[0].xEnd).toBeCloseTo(1.5, 4);
    expect(osbPieces[0].yEnd).toBeCloseTo(1.25, 4);
    // Sill piece under window [1.5, 2.5] x [0, 0.85]
    expect(osbPieces[1].xStart).toBeCloseTo(1.5, 4);
    expect(osbPieces[1].xEnd).toBeCloseTo(2.5, 4);
    expect(osbPieces[1].yEnd).toBeCloseTo(0.85, 4);
  });

  it('derives outer wall thickness strictly from wallLayers even when wall.thickness is mismatched', () => {
    const demo = DEMO_PROJECTS.cabin_5x35_saddle.project;
    const expectedT = demo.wallLayers.outer + demo.wallLayers.middle + demo.wallLayers.inner; // 0.14m

    // Corrupt wall.thickness on every wall to a deliberately wrong value (0.44m)
    const corruptedState: ProjectState = {
      ...makeState({
        dimensions: demo.dimensions,
        wallLayers: demo.wallLayers,
      }),
      roof: { ...demo.roof },
      roofCovers: { ...DEFAULT_ROOF_COVERS, ...(demo.roofCovers || {}) },
      floors: demo.floors.map((f) => ({
        ...f,
        walls: f.walls.map((w) => ({ ...w, thickness: 0.44 })),
      })),
    };

    const envelope = computeRoofEnvelope(corruptedState);
    const expectedHalfGable = demo.dimensions.width / 2 + expectedT * 0.5;
    const expectedEaveHalfW = expectedHalfGable + demo.roof.overhang;
    expect(envelope.halfGableWidth).toBeCloseTo(expectedHalfGable, 5);
    expect(envelope.eaveHalfWidth).toBeCloseTo(expectedEaveHalfW, 5);

    // Verify rafters generated by generateRoof sit flush at the wallLayers-derived eave X (not shifted by 0.44m)
    const rightRafter = generateRoof(corruptedState).find((m) => m.id.includes('roof-rafter-saddle-right'))!;
    expect(rightRafter).toBeDefined();
    const angleRad = (demo.roof.inclination * Math.PI) / 180;
    const rafterOuterEaveX = rightRafter.position[0] + (rightRafter.size[0] / 2) * Math.cos(angleRad);
    expect(rafterOuterEaveX).toBeCloseTo(expectedEaveHalfW, 4);

    // Fascia sits flush outside the rafter eave X
    const placement = computeRoofExteriorPlacement(envelope, corruptedState.roofCovers, 'saddle', 'solid');
    const rightFascia = placement.fasciaBoards.find((b) => b.key === 'saddle-right-fascia')!;
    expect(rightFascia.position[0] - rightFascia.size[0] / 2).toBeCloseTo(rafterOuterEaveX + 0.002, 4);
  });

  it('draws diagonal sloped top plates with matching SVG rotation on sloped flat-roof and vaulted gable walls', () => {
    // 1. Flat-roof cabin (no attic floor): front wall slopes downward left->right by 8°
    const flatDemo = DEMO_PROJECTS.cabin_5x35_flat.project;
    const flatState: ProjectState = {
      ...makeState({
        dimensions: flatDemo.dimensions,
        wallLayers: flatDemo.wallLayers,
      }),
      roof: { ...flatDemo.roof },
      floors: flatDemo.floors,
    };
    const flatMembers = generateFraming(flatState).filter(
      (m) => m.group === 'wall' && m.floorId === 'floor-0' && m.wallId === 'wall-front'
    );
    const flatFrontWall = flatState.floors[0].walls.find((w) => w.id === 'wall-front')!;
    const flatTopPlates = flatMembers.filter((m) => m.id.includes('top-plate'));
    expect(flatTopPlates.length).toBe(1);
    expect(getWallMemberDetails(flatTopPlates[0], flatFrontWall).role).toBe('Top Plate (Sloped)');

    const flatSvg = generateWallSVGString(
      flatFrontWall,
      flatMembers,
      flatState.dimensions.heightPerFloor,
      () => '1',
      0,
      false,
      'test-flat-wall',
      0
    );
    // Negative 3D slope (-8°) becomes +8.00° clockwise rotation in SVG (+Y down)
    expect(flatSvg.includes('transform="rotate(8.00,')).toBe(true);

    // 2. Vaulted saddle gable wall (hasRoofFloor: false): two opposing diagonal top plates (+30° and -30°)
    const gableState = makeState({ dimensions: { width: 4.0, depth: 3.0, heightPerFloor: 2.5 } });
    gableState.roof = { ...gableState.roof, type: 'saddle', inclination: 30, hasRoofFloor: false };
    const gableMembers = generateFraming(gableState).filter(
      (m) => m.group === 'wall' && m.floorId === 'floor-0' && m.wallId === 'wall-front'
    );
    const gableFrontWall = gableState.floors[0].walls.find((w) => w.id === 'wall-front')!;
    const gableSvg = generateWallSVGString(
      gableFrontWall,
      gableMembers,
      gableState.dimensions.heightPerFloor,
      () => '1',
      0,
      false,
      'test-gable-wall',
      0
    );
    expect(gableSvg.includes('transform="rotate(-30.00,')).toBe(true);
    expect(gableSvg.includes('transform="rotate(30.00,')).toBe(true);
  });
});

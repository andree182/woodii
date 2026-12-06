import { describe, it, expect } from './testUtils';
import { ProjectState } from '../../../types';
import { createOuterWalls } from '../../../store';
import { generateRoof, RAFTER_HEIGHT } from '../roofGenerator';
import {
  computeRoofCutSummary,
  generateRoofCrossSectionSVG,
  generateRoofPlanSVG,
} from '../../../components/sidebar/bom/roofDrawingUtils';
import { DEFAULT_INSULATION_CONFIG, DEFAULT_ROOF_COVERS } from '../../wallGeometry';

function makeRoofState(roofOverrides: Partial<ProjectState['roof']>): ProjectState {
  const dimensions = { width: 4.0, depth: 3.0, heightPerFloor: 2.6 };
  const wallLayers = { outer: 0.02, middle: 0.10, inner: 0.03 };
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
      inclination: 30,
      overhang: 0.35,
      gableOverhang: 0.3,
      collarTieHeight: 0.8,
      saddleStyle: 'collar_tie',
      flatStyle: 'empty',
      atticWidthRatio: 0.5,
      monopitchStudCount: 3,
      hasRoofFloor: true,
      thickness: 0.14,
      constructionWidth: 0.1,
      ...roofOverrides,
    },
    foundation: { type: 'slab' },
    wallLayers,
    wallPreset: 'custom',
    structuralConfig: { wallBlocking: false, floorBlocking: false, floorJoistHeight: 0.14 },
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
  };
}

describe('Roof Construction Drawings & Cut Details', () => {
  it('computes exact rafter edge length, stock length, plumb setback, cut face, and cut angles', () => {
    const state = makeRoofState({ type: 'saddle', inclination: 30, overhang: 0.35 });
    const members = generateRoof(state);
    const summary = computeRoofCutSummary(state, members);

    const angleRad = (30 * Math.PI) / 180;
    const halfGableW = 4.0 / 2 + 0.15 / 2;
    const expectedEdge = (halfGableW + 0.35 - 0.02) / Math.cos(angleRad);
    const expectedSetback = RAFTER_HEIGHT * Math.tan(angleRad);
    const expectedStock = expectedEdge + expectedSetback;

    expect(summary.rafter.pitchDeg).toBe(30);
    expect(summary.rafter.plumbMitreDeg).toBe(30);
    expect(summary.rafter.plumbCornerDeg).toBe(60);
    expect(summary.rafter.edgeLength).toBeCloseTo(expectedEdge, 4);
    expect(summary.rafter.plumbSetback).toBeCloseTo(expectedSetback, 4);
    expect(summary.rafter.stockLength).toBeCloseTo(expectedStock, 4);
    expect(summary.rafter.plumbFaceLength).toBeCloseTo(RAFTER_HEIGHT / Math.cos(angleRad), 4);
    expect(summary.rafter.eaveToWallEdge).toBeCloseTo(0.35 / Math.cos(angleRad), 4);
    expect(summary.ridgeLength).toBeDefined();
    expect(summary.overhangBlockingLength).toBeGreaterThan(0.1);
  });

  it('extracts mitered diagonal brace edge lengths and cut angles for sturdy_attic and monopitch roofs', () => {
    // 1. Sturdy attic saddle roof
    const sturdy = makeRoofState({ type: 'saddle', inclination: 35, saddleStyle: 'sturdy_attic', collarTieHeight: 0.9 });
    const sturdyMembers = generateRoof(sturdy);
    const sturdySummary = computeRoofCutSummary(sturdy, sturdyMembers);

    expect(sturdySummary.diagonals.length).toBe(1);
    const d = sturdySummary.diagonals[0];
    expect(d.stockLength).toBeGreaterThan(0.2);
    expect(d.topEdgeLength).toBeGreaterThan(0.1);
    expect(d.bottomEdgeLength).toBeGreaterThan(0.1);
    expect(d.stockLength).toBeGreaterThan(d.bottomEdgeLength); // miter cut trims short side shorter than tip-to-tip stock
    expect(d.topCutLabel).toBe('Rafter');
    expect(d.studCutMitreDeg).toBeGreaterThan(0);

    // 2. Monopitch flat roof
    const mono = makeRoofState({ type: 'flat', inclination: 12, flatStyle: 'monopitch', monopitchStudCount: 4 });
    const monoMembers = generateRoof(mono);
    const monoSummary = computeRoofCutSummary(mono, monoMembers);

    expect(monoSummary.diagonals.length).toBe(3);
    expect(monoSummary.verticalStudHeights.length).toBe(4);
    monoSummary.diagonals.forEach((diag) => {
      expect(diag.stockLength).toBeGreaterThan(0.2);
      expect(diag.studCutMitreDeg).toBeGreaterThan(0);
      expect(diag.topCutLabel).toBe('Right Stud');
      expect(diag.topCutMitreDeg).toBeCloseTo(diag.studCutMitreDeg, 3);
    });
  });

  it('generates valid annotated SVG markup for cross-section and top-down plan in both screen and print variants', () => {
    const state = makeRoofState({ type: 'saddle', inclination: 25, saddleStyle: 'sturdy_attic' });
    const members = generateRoof(state);
    const dummyId = () => '#1';

    const crossSvg = generateRoofCrossSectionSVG(state, members, dummyId, false, 'test-cross');
    const crossPrintSvg = generateRoofCrossSectionSVG(state, members, dummyId, true, 'test-cross-print');
    const planSvg = generateRoofPlanSVG(state, members, false, 'test-plan');

    expect(crossSvg.includes('<svg')).toBe(true);
    expect(crossSvg.includes('RAFTER CUT DETAIL')).toBe(true);
    expect(crossSvg.includes('25.0°')).toBe(true);
    expect(crossSvg.includes('65.0°')).toBe(true);
    expect(crossPrintSvg.includes('#ffffff')).toBe(true);
    expect(planSvg.includes('<svg')).toBe(true);
    expect(planSvg.includes('Roof Width')).toBe(true);
    expect(planSvg.includes('Roof Depth')).toBe(true);
  });
});

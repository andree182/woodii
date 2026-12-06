import { InsulationConfig, ProjectState, RoofCoversConfig } from '../types';
import {
  DEFAULT_INSULATION_CONFIG,
  getFloorHeight,
  getFloorJoistHeightAtLevel,
  getFloorWallBaseHeight,
  getJoistHeightAboveFloor,
  getOuterWallHeightBounds,
  getTotalBuildingWallHeight,
  getWallDisplayTitle,
  getWallLength,
  isRoofFloorEnabled,
  resolveRoofCovers,
} from './wallGeometry';
import { RAFTER_HEIGHT, getGableOverhang } from './framing/roofGenerator';

export interface RoofCoversEstimation {
  roofArea: number;
  sheetingSheets: number;
  sheetingArea: number;
  topCoverPieces: number;
  topCoverArea: number;
  rowsCount: number;
  piecesPerRow: number;
}

export interface WallCoversEstimation {
  wallId: string;
  wallTitle: string;
  netArea: number;
  grossArea: number;
  openingsArea: number;
  external: {
    material: string;
    linearMeters: number;
    piecesCount: number;
  };
  internal: {
    material: string;
    linearMeters: number;
    piecesCount: number;
  };
}

export interface InsulationZoneEstimation {
  zone: string;
  thicknessMm: number;
  netArea: number;
  sheets: number;
  packs: number;
  volumeM3: number;
}

export interface InsulationBOM {
  material: InsulationConfig['material'];
  sheetWidth: number;
  sheetLength: number;
  sheetArea: number;
  sheetsPerPack: number;
  zones: InsulationZoneEstimation[];
  totalArea: number;
  totalSheets: number;
  totalPacks: number;
  totalVolumeM3: number;
}

export interface FlashingBOM {
  material: NonNullable<RoofCoversConfig['flashingMaterial']>;
  pieceLength: number;
  overlap: number;
  width: number;
  eaveNetMeters: number;
  eavePieces: number;
  gableNetMeters: number;
  gablePieces: number;
  totalNetMeters: number;
  totalOverlapMeters: number;
  totalPurchasedMeters: number;
  totalPieces: number;
  overlapJoints: number;
}

export interface GuttersBOM {
  material: NonNullable<RoofCoversConfig['gutterMaterial']>;
  gutterDiameter: number;
  gutterSectionLength: number;
  downspoutDiameter: number;
  gutterRuns: number;
  gutterMeters: number;
  gutterSections: number;
  gutterConnectors: number;
  gutterBrackets: number;
  endCaps: number;
  outlets: number;
  downspoutCount: number;
  downspoutMeters: number;
  downspoutPieces: number;
  downspoutElbows: number;
  downspoutClamps: number;
}

export interface CoversBOM {
  roof: RoofCoversEstimation;
  walls: WallCoversEstimation[];
  insulation: InsulationBOM;
  flashing: FlashingBOM;
  gutters: GuttersBOM;
  totals: {
    externalCladdingMeters: number;
    externalCladdingPieces: number;
    externalOSBSheets: number;
    internalOSBSheets: number;
    internalPlasterboardSheets: number;
    internalCladdingMeters: number;
    internalCladdingPieces: number;
    roofSheetingSheets: number;
    roofShinglesCount: number;
    roofTilesCount: number;
    roofPlatesCount: number;
    soffitMeters: number;
    soffitPieces: number;
    fasciaMeters: number;
    fasciaPieces: number;
    gableMeters: number;
    gablePieces: number;
    flashingMeters: number;
    flashingPieces: number;
    gutterMeters: number;
    gutterSections: number;
    downspoutMeters: number;
    downspoutPieces: number;
    insulationSheets: number;
    insulationPacks: number;
    insulationArea: number;
    insulationVolumeM3: number;
  };
}

/**
 * Calculates how many pieces of length `pieceLength` are needed to cover a single continuous run
 * of length `runLength` when consecutive pieces must overlap by `overlap`.
 */
export function calculateOverlappedPieces(
  runLength: number,
  pieceLength: number,
  overlap: number
): { pieces: number; joints: number; overlapMeters: number } {
  if (runLength <= 1e-6) {
    return { pieces: 0, joints: 0, overlapMeters: 0 };
  }
  const safePiece = Math.max(0.2, pieceLength);
  const safeOverlap = Math.max(0, Math.min(overlap, safePiece * 0.5));
  if (runLength <= safePiece + 1e-6) {
    return { pieces: 1, joints: 0, overlapMeters: 0 };
  }
  const effectiveAdvance = safePiece - safeOverlap;
  const extraPieces = Math.ceil((runLength - safePiece - 1e-6) / effectiveAdvance);
  const pieces = 1 + extraPieces;
  const joints = pieces - 1;
  return { pieces, joints, overlapMeters: joints * safeOverlap };
}

export function calculateCoversBOM(state: ProjectState): CoversBOM {
  const { width, depth } = state.dimensions;
  const totalFloors = state.floors.length;
  const wallThickness = state.floors[0]?.walls[0]?.thickness || 0.15;
  const angleRad = (state.roof.inclination * Math.PI) / 180;

  // ----------------------------------------------------
  // 1. ROOF SURFACE CALCULATIONS
  // ----------------------------------------------------
  const eaveOverhang = state.roof.overhang;
  const gableOverhang = getGableOverhang(state.roof);
  let roofArea = 0;
  let slopeLength = 0;
  const slopeDepth = depth + gableOverhang * 2;
  let slopeCount = 1;

  if (state.roof.type === 'flat') {
    slopeLength = (width + wallThickness) / Math.cos(angleRad) + eaveOverhang * 2;
    roofArea = slopeLength * slopeDepth;
    slopeCount = 1;
  } else {
    // saddle roof
    const halfGableWidth = width / 2 + wallThickness * 0.5;
    const halfRoofWidth = halfGableWidth + eaveOverhang;
    slopeLength = halfRoofWidth / Math.cos(angleRad);
    roofArea = 2 * slopeLength * slopeDepth;
    slopeCount = 2;
  }

  // A. Sheeting (OSB / Plywood)
  let sheetingSheets = 0;
  let sheetSize = 2.50 * 1.25; // Default OSB 2500x1250
  if (state.topCover.sheetingMaterial === 'osb_625') {
    sheetSize = 2.50 * 0.625;
  } else if (state.topCover.sheetingMaterial === 'plywood') {
    sheetSize = 2.44 * 1.22;
  }
  
  if (state.topCover.sheetingMaterial !== 'none') {
    sheetingSheets = Math.ceil((roofArea / sheetSize) * 1.10); // 10% wastage
  }

  // B. Top Cover Pieces (Shingles, Tiles, Plates)
  let topCoverPieces = 0;
  let rowsCount = 0;
  let piecesPerRow = 0;

  const expW = state.topCover.visibleWidth || state.topCover.width;
  const expH = state.topCover.visibleHeight || state.topCover.height;

  if (state.topCover.material === 'shingles' || state.topCover.material === 'tiles') {
    rowsCount = Math.ceil(slopeLength / expH);
    piecesPerRow = Math.ceil(slopeDepth / expW);
    topCoverPieces = rowsCount * piecesPerRow * slopeCount;
  } else if (state.topCover.material === 'plates') {
    // Aluminum plates (length default 2.0m, width 1.0m, exposure width 0.95m, exposure length 1.85m)
    const exposureW = state.topCover.width - 0.05;
    const exposureH = state.topCover.height - 0.15;
    rowsCount = Math.ceil(slopeLength / exposureH);
    piecesPerRow = Math.ceil(slopeDepth / exposureW);
    topCoverPieces = rowsCount * piecesPerRow * slopeCount;
  }

  const roofEstimation: RoofCoversEstimation = {
    roofArea,
    sheetingSheets,
    sheetingArea: sheetingSheets * sheetSize,
    topCoverPieces,
    topCoverArea: topCoverPieces * (expW * expH),
    rowsCount,
    piecesPerRow
  };

  // ----------------------------------------------------
  // 2. WALL SURFACE CALCULATIONS (Internal and External)
  // ----------------------------------------------------
  const wallEstimations: WallCoversEstimation[] = [];

  let totalExtCladdingMeters = 0;
  let totalExtCladdingPieces = 0;
  let totalExtOSBSheets = 0;
  let totalIntOSBSheets = 0;
  let totalIntPlasterboardSheets = 0;
  let totalIntCladdingMeters = 0;
  let totalIntCladdingPieces = 0;

  const hasRoofFloor = isRoofFloorEnabled(state.roof);
  const groundJoistHeight = getFloorJoistHeightAtLevel(0, state.floors, state.roof, state.structuralConfig);

  state.floors.forEach((floor) => {
    const isTopFloor = floor.level === totalFloors - 1;
    const floorHeight = getFloorHeight(floor, state.dimensions);
    const joistHeight = getJoistHeightAboveFloor(floor.level, state.floors, state.roof, state.structuralConfig);
    // External walls
    floor.walls.forEach((wall) => {
      const wallLength = getWallLength(wall);
      const bounds = getOuterWallHeightBounds(
        wall,
        floor.level,
        totalFloors,
        state.dimensions,
        state.roof,
        floorHeight,
        joistHeight
      );
      let wallHeight = (bounds.hLeft + bounds.hRight) / 2;
      if (bounds.isGablePeaked && bounds.hPeak !== undefined) {
        wallHeight = (bounds.hLeft + bounds.hPeak) / 2;
      } else if (!bounds.isSloped && (!isTopFloor || hasRoofFloor) && wallHeight < floorHeight) {
        // Exterior wall area includes the rim joist band up to floorHeight
        wallHeight = Math.min(floorHeight, wallHeight + joistHeight);
      }
      const grossArea = wallLength * wallHeight;

      let openingsArea = 0;
      wall.subObjects.forEach((obj) => {
        openingsArea += obj.width * obj.height;
      });

      const netArea = Math.max(0, grossArea - openingsArea);
      const wallTitle = `${floor.level === 0 ? 'Ground' : `Floor ${floor.level + 1}`} - ${getWallDisplayTitle(wall.id)}`;

      // A. External Cladding Calculation
      let extMeters = 0;
      let extPieces = 0;
      const extConfig = state.wallCovers.external;

      if (extConfig.material === 'rhombus' || extConfig.material === 'decking') {
        const boardH = extConfig.width + (extConfig.gap || 0.01);
        const rows = Math.ceil(wallHeight / boardH);
        extMeters = (rows * wallLength) * (netArea / grossArea); // proportional coverage
        extPieces = Math.ceil(extMeters / extConfig.length);
        totalExtCladdingMeters += extMeters;
        totalExtCladdingPieces += extPieces;
      } else if (extConfig.material === 'osb_1250') {
        const sheets = Math.ceil((netArea / (2.50 * 1.25)) * 1.12); // 12% cut wastage
        extPieces = sheets;
        totalExtOSBSheets += sheets;
      } else if (extConfig.material === 'osb_625') {
        const sheets = Math.ceil((netArea / (2.50 * 0.625)) * 1.12);
        extPieces = sheets;
        totalExtOSBSheets += sheets;
      }

      // B. Internal Lining Calculation
      let intMeters = 0;
      let intPieces = 0;
      const intConfig = state.wallCovers.internal;

      if (intConfig.material === 'decking') {
        const boardH = intConfig.width + (intConfig.gap || 0);
        const rows = Math.ceil(wallHeight / boardH);
        intMeters = (rows * wallLength) * (netArea / grossArea);
        intPieces = Math.ceil(intMeters / intConfig.length);
        totalIntCladdingMeters += intMeters;
        totalIntCladdingPieces += intPieces;
      } else if (intConfig.material === 'osb_1250') {
        const sheets = Math.ceil((netArea / (2.50 * 1.25)) * 1.12);
        intPieces = sheets;
        totalIntOSBSheets += sheets;
      } else if (intConfig.material === 'osb_625') {
        const sheets = Math.ceil((netArea / (2.50 * 0.625)) * 1.12);
        intPieces = sheets;
        totalIntOSBSheets += sheets;
      } else if (intConfig.material === 'plasterboard') {
        // Assume standard gypsum board 2.0 x 1.2
        const size = intConfig.width * intConfig.length || 2.4;
        const sheets = Math.ceil((netArea / size) * 1.12);
        intPieces = sheets;
        totalIntPlasterboardSheets += sheets;
      }

      wallEstimations.push({
        wallId: `${floor.id}-${wall.id}`,
        wallTitle,
        netArea,
        grossArea,
        openingsArea,
        external: {
          material: extConfig.material,
          linearMeters: extMeters,
          piecesCount: extPieces
        },
        internal: {
          material: intConfig.material,
          linearMeters: intMeters,
          piecesCount: intPieces
        }
      });
    });

    // Partition walls
    (floor.internalWalls || []).forEach((wall, idx) => {
      const wallLength = getWallLength(wall);
      const wallHeight = getFloorWallBaseHeight(floor.level, totalFloors, floorHeight, hasRoofFloor, joistHeight);
      const grossArea = wallLength * wallHeight;

      let openingsArea = 0;
      wall.subObjects.forEach((obj) => {
        openingsArea += obj.width * obj.height;
      });

      const netArea = Math.max(0, grossArea - openingsArea);
      const wallTitle = `${floor.level === 0 ? 'Ground' : `Floor ${floor.level + 1}`} - Partition Wall ${idx + 1}`;

      // Partition walls have lining on BOTH sides (internal lining config applied twice)
      const intConfig = state.wallCovers.internal;
      let intMeters = 0;
      let intPieces = 0;

      if (intConfig.material === 'decking') {
        const boardH = intConfig.width + (intConfig.gap || 0);
        const rows = Math.ceil(wallHeight / boardH);
        intMeters = (rows * wallLength * 2) * (netArea / grossArea); // Double-sided
        intPieces = Math.ceil(intMeters / intConfig.length);
        totalIntCladdingMeters += intMeters;
        totalIntCladdingPieces += intPieces;
      } else if (intConfig.material === 'osb_1250') {
        const sheets = Math.ceil(((netArea * 2) / (2.50 * 1.25)) * 1.12);
        intPieces = sheets;
        totalIntOSBSheets += sheets;
      } else if (intConfig.material === 'osb_625') {
        const sheets = Math.ceil(((netArea * 2) / (2.50 * 0.625)) * 1.12);
        intPieces = sheets;
        totalIntOSBSheets += sheets;
      } else if (intConfig.material === 'plasterboard') {
        const size = intConfig.width * intConfig.length || 2.4;
        const sheets = Math.ceil(((netArea * 2) / size) * 1.12);
        intPieces = sheets;
        totalIntPlasterboardSheets += sheets;
      }

      wallEstimations.push({
        wallId: wall.id,
        wallTitle,
        netArea,
        grossArea,
        openingsArea,
        // Partition walls have no external side covers
        external: {
          material: 'none',
          linearMeters: 0,
          piecesCount: 0
        },
        internal: {
          material: intConfig.material,
          linearMeters: intMeters,
          piecesCount: intPieces
        }
      });
    });
  });

  // C. Roof Trims & Bottom/Side Covers (Soffit, Fascia, Gable Wind Boards)
  let soffitMeters = 0;
  let soffitPieces = 0;
  let fasciaMeters = 0;
  let fasciaPieces = 0;
  let gableMeters = 0;
  let gablePieces = 0;

  const roofCovers = resolveRoofCovers(state.roofCovers);

  const boardStandardLength = 4.0; // standard board length: 4m

  // 1. Soffit (overhang bottom lining)
  if (roofCovers.soffitMaterial !== 'none') {
    // Eaves overhang soffit area (X-axis left/right sides)
    const eavesSoffitArea = 2 * eaveOverhang * depth;
    // Gable ends overhang soffit area (2 ends × slopeCount sloped sides)
    const gableSoffitArea = 2 * slopeCount * gableOverhang * slopeLength;
    const totalSoffitArea = eavesSoffitArea + gableSoffitArea;
    const boardWidth = roofCovers.soffitWidth || 0.12;
    
    soffitMeters = totalSoffitArea / boardWidth;
    soffitPieces = Math.ceil(soffitMeters / boardStandardLength);
  }

  // 2. Fascia (horizontal eaves board)
  if (roofCovers.fasciaMaterial !== 'none') {
    // 2 eave sides along the depth of the building + gable overhangs
    fasciaMeters = 2 * slopeDepth;
    fasciaPieces = Math.ceil(fasciaMeters / boardStandardLength);
  }

  // 3. Gable Board (slanted wind board on gable ends)
  if (roofCovers.gableMaterial !== 'none') {
    // 2 gable ends × slopeCount pitch lines
    gableMeters = 2 * slopeCount * slopeLength;
    gablePieces = Math.ceil(gableMeters / boardStandardLength);
  }

  // 4. Roof Flashing (eave drip-edge + gable/rake edge flashing with overlap)
  const flashingPieceLength = Math.max(0.5, roofCovers.flashingPieceLength || 2.0);
  const flashingOverlap = Math.max(0, Math.min(roofCovers.flashingOverlap ?? 0.1, flashingPieceLength * 0.5));
  const flashingWidth = Math.max(0.05, roofCovers.flashingWidth || 0.12);

  let flashingEaveNetMeters = 0;
  let flashingEavePieces = 0;
  let flashingGableNetMeters = 0;
  let flashingGablePieces = 0;
  let flashingOverlapJoints = 0;
  let flashingOverlapMeters = 0;

  if (roofCovers.flashingMaterial !== 'none') {
    // Eave drip-edge runs: both eaves on saddle roof; low (right) eave on flat roof
    const eaveRuns = state.roof.type === 'flat' ? [slopeDepth] : [slopeDepth, slopeDepth];
    // Rake / wind-edge flashing runs: 4 sloped gable edges on saddle; 2 sloped gable edges + 1 high-edge cap on flat
    const gableRuns =
      state.roof.type === 'flat'
        ? [slopeLength, slopeLength, slopeDepth]
        : [slopeLength, slopeLength, slopeLength, slopeLength];

    for (const run of eaveRuns) {
      flashingEaveNetMeters += run;
      const calc = calculateOverlappedPieces(run, flashingPieceLength, flashingOverlap);
      flashingEavePieces += calc.pieces;
      flashingOverlapJoints += calc.joints;
      flashingOverlapMeters += calc.overlapMeters;
    }

    for (const run of gableRuns) {
      flashingGableNetMeters += run;
      const calc = calculateOverlappedPieces(run, flashingPieceLength, flashingOverlap);
      flashingGablePieces += calc.pieces;
      flashingOverlapJoints += calc.joints;
      flashingOverlapMeters += calc.overlapMeters;
    }
  }

  const flashingTotalPieces = flashingEavePieces + flashingGablePieces;
  const flashingTotalNetMeters = flashingEaveNetMeters + flashingGableNetMeters;
  const flashingTotalPurchasedMeters = flashingTotalPieces * flashingPieceLength;

  const flashingBOM: FlashingBOM = {
    material: roofCovers.flashingMaterial,
    pieceLength: flashingPieceLength,
    overlap: flashingOverlap,
    width: flashingWidth,
    eaveNetMeters: flashingEaveNetMeters,
    eavePieces: flashingEavePieces,
    gableNetMeters: flashingGableNetMeters,
    gablePieces: flashingGablePieces,
    totalNetMeters: flashingTotalNetMeters,
    totalOverlapMeters: flashingOverlapMeters,
    totalPurchasedMeters: flashingTotalPurchasedMeters,
    totalPieces: flashingTotalPieces,
    overlapJoints: flashingOverlapJoints,
  };

  // 5. Rain Gutters & Downspouts
  const gutterDiameter = Math.max(0.08, roofCovers.gutterDiameter || 0.125);
  const gutterSectionLength = Math.max(1.0, roofCovers.gutterSectionLength || 3.0);
  const downspoutDiameter = Math.max(0.05, roofCovers.downspoutDiameter || 0.08);
  const gutterRuns = roofCovers.gutterMaterial !== 'none' ? (state.roof.type === 'flat' ? 1 : 2) : 0;

  let gutterMeters = 0;
  let gutterSections = 0;
  let gutterConnectors = 0;
  let gutterBrackets = 0;
  let endCaps = 0;
  let outlets = 0;
  let downspoutCount = 0;
  let downspoutMeters = 0;
  let downspoutPieces = 0;
  let downspoutElbows = 0;
  let downspoutClamps = 0;

  if (gutterRuns > 0) {
    const sectionsPerRun = Math.max(1, Math.ceil((slopeDepth - 1e-6) / gutterSectionLength));
    const bracketsPerRun = Math.max(2, Math.ceil(slopeDepth / 0.6) + 1);

    gutterMeters = gutterRuns * slopeDepth;
    gutterSections = gutterRuns * sectionsPerRun;
    gutterConnectors = gutterRuns * Math.max(0, sectionsPerRun - 1);
    gutterBrackets = gutterRuns * bracketsPerRun;
    endCaps = gutterRuns * 2;
    outlets = gutterRuns;
    downspoutCount = gutterRuns;

    const topElevation = getTotalBuildingWallHeight(state.floors, state.dimensions, state.structuralConfig);
    const sheetT = state.topCover.sheetingMaterial !== 'none' ? (state.topCover.sheetingThickness || 0.015) : 0;
    const roofLayerHeight = RAFTER_HEIGHT + sheetT;
    const fasciaT = roofCovers.fasciaMaterial !== 'none' ? roofCovers.fasciaThickness : 0;

    // Exact world Y of the eave roof surface at the gutter edge
    let yTopEave: number;
    if (state.roof.type === 'flat') {
      const posY =
        topElevation +
        (width / 2 + wallThickness / 2) * Math.tan(angleRad) +
        (slopeLength / 2) * Math.sin(angleRad);
      yTopEave = posY - slopeLength * Math.sin(angleRad) + roofLayerHeight / Math.cos(angleRad);
    } else {
      yTopEave = topElevation - eaveOverhang * Math.tan(angleRad) + roofLayerHeight / Math.cos(angleRad);
    }

    const gutterBottomY = Math.max(0.5, yTopEave - 0.04 - gutterDiameter);
    const verticalRun = Math.max(0.5, gutterBottomY - 0.15);
    const horizontalOffset = Math.max(0, eaveOverhang + fasciaT + gutterDiameter / 2);
    // 45-degree angled swan-neck offset from gutter outlet back to the outer wall face
    const swanNeckRun = horizontalOffset > 0.03 ? horizontalOffset * Math.SQRT2 : 0;
    const perDownspoutLength = verticalRun + swanNeckRun;

    downspoutMeters = downspoutCount * perDownspoutLength;
    downspoutPieces = downspoutCount * Math.max(1, Math.ceil((perDownspoutLength - 1e-6) / gutterSectionLength));
    // 2 elbows for overhang return swan-neck + 1 bottom discharge shoe (or 1 bottom shoe if flush)
    downspoutElbows = downspoutCount * (horizontalOffset > 0.05 ? 3 : 1);
    downspoutClamps = downspoutCount * Math.max(2, Math.ceil(verticalRun / 1.5) + 1);
  }

  const guttersBOM: GuttersBOM = {
    material: roofCovers.gutterMaterial,
    gutterDiameter,
    gutterSectionLength,
    downspoutDiameter,
    gutterRuns,
    gutterMeters,
    gutterSections,
    gutterConnectors,
    gutterBrackets,
    endCaps,
    outlets,
    downspoutCount,
    downspoutMeters,
    downspoutPieces,
    downspoutElbows,
    downspoutClamps,
  };

  // ----------------------------------------------------
  // 3. INSULATION CALCULATIONS (Rockwool / Wool / Boards)
  // ----------------------------------------------------
  const insConfig: InsulationConfig = {
    ...DEFAULT_INSULATION_CONFIG,
    ...(state.insulation || {}),
  };
  const insSheetW = Math.max(0.1, insConfig.sheetWidth || 0.6);
  const insSheetL = Math.max(0.1, insConfig.sheetLength || 1.0);
  const insSheetArea = insSheetW * insSheetL;
  const sheetsPerPack = Math.max(1, Math.round(insConfig.sheetsPerPack || 6));
  const insulationZones: InsulationZoneEstimation[] = [];

  if (insConfig.material !== 'none') {
    const addZone = (zone: string, netArea: number, thicknessM: number) => {
      if (netArea <= 0.01 || thicknessM <= 0.001) return;
      const sheets = Math.ceil((netArea / insSheetArea) * 1.05); // 5% cutting wastage
      const packs = Math.ceil(sheets / sheetsPerPack);
      insulationZones.push({
        zone,
        thicknessMm: Math.round(thicknessM * 1000),
        netArea,
        sheets,
        packs,
        volumeM3: netArea * thicknessM,
      });
    };

    if (insConfig.insulateWalls) {
      const outerWallsNetArea = wallEstimations
        .filter((w) => !w.wallId.startsWith('internal-'))
        .reduce((sum, w) => sum + w.netArea, 0);
      const wallCavityThickness = state.wallLayers?.middle ?? 0.1;
      addZone('Outer Walls (between studs)', outerWallsNetArea, wallCavityThickness);
    }

    if (insConfig.insulateRoof) {
      addZone('Roof Slope (between rafters)', roofArea, RAFTER_HEIGHT);
    }

    if (insConfig.insulateFloor) {
      const groundFloor = state.floors[0];
      const openingArea = groundFloor?.floorOpening
        ? groundFloor.floorOpening.width * groundFloor.floorOpening.depth
        : 0;
      const groundFloorNetArea = Math.max(0, width * depth - openingArea);
      addZone('Ground Floor (between joists)', groundFloorNetArea, groundJoistHeight);
    }

    if (insConfig.insulatePartitions) {
      const partitionWallsNetArea = wallEstimations
        .filter((w) => w.wallId.startsWith('internal-'))
        .reduce((sum, w) => sum + w.netArea, 0);
      const firstPartition = state.floors
        .flatMap((f) => f.internalWalls || [])
        .find(() => true);
      const partitionThickness = firstPartition?.timberSize.width ?? 0.07;
      addZone('Internal Partitions (acoustic)', partitionWallsNetArea, partitionThickness);
    }
  }

  const totalInsArea = insulationZones.reduce((sum, z) => sum + z.netArea, 0);
  const totalInsSheets = insulationZones.reduce((sum, z) => sum + z.sheets, 0);
  const totalInsPacks = insulationZones.reduce((sum, z) => sum + z.packs, 0);
  const totalInsVolumeM3 = insulationZones.reduce((sum, z) => sum + z.volumeM3, 0);

  const insulationBOM: InsulationBOM = {
    material: insConfig.material,
    sheetWidth: insSheetW,
    sheetLength: insSheetL,
    sheetArea: insSheetArea,
    sheetsPerPack,
    zones: insulationZones,
    totalArea: totalInsArea,
    totalSheets: totalInsSheets,
    totalPacks: totalInsPacks,
    totalVolumeM3: totalInsVolumeM3,
  };

  return {
    roof: roofEstimation,
    walls: wallEstimations,
    insulation: insulationBOM,
    flashing: flashingBOM,
    gutters: guttersBOM,
    totals: {
      externalCladdingMeters: totalExtCladdingMeters,
      externalCladdingPieces: totalExtCladdingPieces,
      externalOSBSheets: totalExtOSBSheets,
      internalOSBSheets: totalIntOSBSheets,
      internalPlasterboardSheets: totalIntPlasterboardSheets,
      internalCladdingMeters: totalIntCladdingMeters,
      internalCladdingPieces: totalIntCladdingPieces,
      roofSheetingSheets: sheetingSheets,
      roofShinglesCount: state.topCover.material === 'shingles' ? topCoverPieces : 0,
      roofTilesCount: state.topCover.material === 'tiles' ? topCoverPieces : 0,
      roofPlatesCount: state.topCover.material === 'plates' ? topCoverPieces : 0,
      soffitMeters,
      soffitPieces,
      fasciaMeters,
      fasciaPieces,
      gableMeters,
      gablePieces,
      flashingMeters: flashingTotalPurchasedMeters,
      flashingPieces: flashingTotalPieces,
      gutterMeters,
      gutterSections,
      downspoutMeters,
      downspoutPieces,
      insulationSheets: totalInsSheets,
      insulationPacks: totalInsPacks,
      insulationArea: totalInsArea,
      insulationVolumeM3: totalInsVolumeM3,
    }
  };
}

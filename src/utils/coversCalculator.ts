import { ProjectState } from '../types';
import {
  DEFAULT_ROOF_COVERS,
  getFloorWallBaseHeight,
  getOuterWallHeightBounds,
  getWallDisplayTitle,
  getWallLength,
} from './wallGeometry';
import { getGableOverhang } from './framing/roofGenerator';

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

export interface CoversBOM {
  roof: RoofCoversEstimation;
  walls: WallCoversEstimation[];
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
  };
}

export function calculateCoversBOM(state: ProjectState): CoversBOM {
  const { width, depth, heightPerFloor } = state.dimensions;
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

  state.floors.forEach((floor) => {
    // External walls
    floor.walls.forEach((wall) => {
      const wallLength = getWallLength(wall);
      const { hLeft, hRight } = getOuterWallHeightBounds(
        wall,
        floor.level,
        totalFloors,
        state.dimensions,
        state.roof
      );
      const wallHeight = (hLeft + hRight) / 2;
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
      const wallHeight = getFloorWallBaseHeight(floor.level, totalFloors, heightPerFloor);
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

  const roofCovers = state.roofCovers || DEFAULT_ROOF_COVERS;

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
    fasciaMeters = 2 * (depth + gableOverhang * 2);
    fasciaPieces = Math.ceil(fasciaMeters / boardStandardLength);
  }

  // 3. Gable Board (slanted wind board on gable ends)
  if (roofCovers.gableMaterial !== 'none') {
    // 2 gable ends × slopeCount pitch lines
    gableMeters = 2 * slopeCount * slopeLength;
    gablePieces = Math.ceil(gableMeters / boardStandardLength);
  }

  return {
    roof: roofEstimation,
    walls: wallEstimations,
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
      gablePieces
    }
  };
}

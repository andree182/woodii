export type BuildingType = 'garden_saddle' | 'garden_flat' | 'playhouse' | 'henhouse' | 'tiny_house';

export interface Dimensions {
  width: number; // in meters (X axis)
  depth: number; // in meters (Z axis)
  heightPerFloor: number; // in meters (Y axis)
}

export interface SubObject {
  id: string;
  type: 'window' | 'door' | 'opening';
  position: number; // offset from start of wall in meters
  width: number;
  height: number;
  elevation?: number; // vertical height offset from floor in meters (default 0 for doors)
  color?: string;
}

export interface Wall {
  id: string;
  start: [number, number]; // 2D [x, z] relative to floor center
  end: [number, number];   // 2D [x, z] relative to floor center
  thickness: number;       // total wall thickness (default 0.15m)
  subObjects: SubObject[];
}

export interface TimberSize {
  thickness: number; // e.g. 0.04m (40mm thickness)
  width: number;     // e.g. 0.07m (70mm width)
}

export interface InternalWall {
  id: string;
  start: [number, number]; // 2D start coordinate relative to floor center
  end: [number, number];   // 2D end coordinate relative to floor center
  timberSize: TimberSize;
  liningThickness: number; // e.g. 0.0125m (drywall lining thickness on both sides)
  subObjects: SubObject[]; // Supports doors
}

export interface Floor {
  id: string;
  level: number; // 0 for ground floor, 1, 2, etc.
  height?: number; // optional per-floor height override in meters (defaults to dimensions.heightPerFloor)
  joistHeight?: number; // optional per-floor joist height override in meters (defaults to structuralConfig.floorJoistHeight)
  walls: Wall[];
  internalWalls?: InternalWall[]; // User-defined internal partition walls
  floorOpening?: {
    x: number;
    z: number;
    width: number;
    depth: number;
  };
}

export type SaddleRoofStyle = 'collar_tie' | 'attic' | 'sturdy_attic';
export type FlatRoofStyle = 'empty' | 'monopitch';

export interface RoofConfig {
  type: 'saddle' | 'flat';
  inclination: number; // in degrees
  overhang: number;    // eave overhang past left/right walls in meters (X axis)
  gableOverhang?: number; // gable overhang past front/back walls in meters (Z axis)
  collarTieHeight?: number; // vertical height of saddle roof collar ties / attic ceiling joist above wall top plate in meters
  saddleStyle?: SaddleRoofStyle; // framing style for saddle roofs (default 'collar_tie')
  flatStyle?: FlatRoofStyle;     // framing style for flat roofs (default 'empty')
  atticWidthRatio?: number;      // horizontal half-span ratio of attic room vs halfGableWidth (default 0.5)
  monopitchStudCount?: number;   // number of vertical web studs in monopitch flat roof truss (default 3)
  hasRoofFloor?: boolean; // whether attic/ceiling floor slab & joists are present (default true)
  roofFloorJoistHeight?: number; // optional joist height override for the attic/roof floor in meters
  thickness: number;   // thickness of roof layers in meters
  constructionWidth: number; // beam width (e.g. 0.1m)
  roofOpening?: {
    x: number;
    z: number;
    width: number;
    depth: number;
  };
}

export interface UIState {
  selectedId: string | null; // Selected wall or sub-object id
  selectedType: 'wall' | 'subObject' | 'roof' | 'floor' | null;
  seeThroughMode: 'solid' | 'seeThrough' | 'sheathing' | 'studsOnly';
  currentFloorView: number; // Active floor to edit / view (-1 for all)
  isDragging: boolean;
  draggedId: string | null;
  draggedType: 'subObject' | 'wallHandle' | 'internalWall' | 'internalWallStart' | 'internalWallEnd' | 'internalWallRotate' | null;
  dragOffset?: [number, number, number?] | null;
  viewMode?: '3D' | 'topDown' | 'walking';
  showHelpModal?: boolean;
}

export interface FoundationConfig {
  type: 'slab' | 'screws';
}

export interface WallLayersConfig {
  outer: number;
  middle: number;
  inner: number;
}

export interface StructuralConfig {
  wallBlocking: boolean;
  floorBlocking: boolean;
  floorJoistHeight?: number; // vertical height of floor joists in meters (default 0.14m)
  showDimensionsOnDrag?: boolean;
}

export interface TopCoverConfig {
  material: 'shingles' | 'tiles' | 'plates';
  width: number;
  height: number;
  visibleWidth: number;
  visibleHeight: number;
  sheetingMaterial: 'osb_1250' | 'osb_625' | 'plywood' | 'none';
  sheetingThickness: number;
}

export interface SideCoverConfig {
  material: 'rhombus' | 'decking' | 'osb_1250' | 'osb_625' | 'plasterboard' | 'none';
  width: number;
  length: number;
  thickness: number;
  gap?: number;
}

export interface WallCoversConfig {
  external: SideCoverConfig;
  internal: SideCoverConfig;
}

export interface RoofCoversConfig {
  soffitMaterial: 'decking' | 'plasterboard' | 'none';
  soffitThickness: number;
  soffitWidth: number;
  
  fasciaMaterial: 'wood_board' | 'none';
  fasciaThickness: number;
  fasciaHeight: number;
  
  gableMaterial: 'wood_board' | 'none';
  gableThickness: number;
  gableHeight: number;

  flashingMaterial?: 'none' | 'steel' | 'aluminum' | 'copper';
  flashingPieceLength?: number;
  flashingOverlap?: number;
  flashingWidth?: number;

  gutterMaterial?: 'none' | 'pvc' | 'steel' | 'aluminum' | 'copper';
  gutterDiameter?: number;
  gutterSectionLength?: number;
  downspoutDiameter?: number;
}

export interface InsulationConfig {
  material: 'rockwool' | 'glasswool' | 'wood_fiber' | 'pir' | 'none';
  sheetWidth: number;      // in meters (e.g. 0.60m)
  sheetLength: number;     // in meters (e.g. 1.00m)
  sheetsPerPack: number;   // sheets per package (e.g. 6)
  insulateWalls: boolean;
  insulateFloor: boolean;
  insulateRoof: boolean;
  insulatePartitions: boolean;
}

export interface ProjectState {
  buildingType: BuildingType;
  dimensions: Dimensions;
  floors: Floor[];
  roof: RoofConfig;
  foundation: FoundationConfig;
  wallLayers: WallLayersConfig;
  wallPreset: 'custom' | 'diffusion_open' | 'diffusion_closed';
  structuralConfig: StructuralConfig;
  topCover: TopCoverConfig;
  wallCovers: WallCoversConfig;
  roofCovers: RoofCoversConfig;
  insulation?: InsulationConfig;
  uiState: UIState;
}


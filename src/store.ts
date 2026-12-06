import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  ProjectState,
  BuildingType,
  Dimensions,
  RoofConfig,
  FoundationConfig,
  WallLayersConfig,
  StructuralConfig,
  UIState,
  Floor,
  Wall,
  InternalWall,
  SubObject,
  TopCoverConfig,
  SideCoverConfig,
  RoofCoversConfig,
  InsulationConfig,
} from './types';
import {
  DEFAULT_FLOOR_HEIGHT,
  DEFAULT_INSULATION_CONFIG,
  DEFAULT_JOIST_HEIGHT,
  DEFAULT_ROOF_COVERS,
  MIN_FLOOR_HEIGHT,
  clampOpeningRect,
  clampSubObject,
  clampSubObjectHorizontal,
  clipLineToRoomBounds,
  getFloorBaseElevation,
  getFloorHeight,
  getFloorWallBaseHeight,
  getInteriorRoomBounds,
  getInternalWallThickness,
  getJoistHeightAboveFloor,
  getOuterWallHeightAt,
  getOuterWallThickness,
  getRoofUndersideLocalHeight,
  getWallLength,
  isPointOnStructuralWall,
  isRoofFloorEnabled,
  snapEndpointToStructuralWalls,
} from './utils/wallGeometry';

// Helper to create default walls based on dimensions
export const createOuterWalls = (width: number, depth: number, thickness = 0.15, level = 0): Wall[] => {
  const halfW = width / 2;
  const halfD = depth / 2;
  return [
    {
      id: 'wall-front',
      // Extended by half-thickness at both ends to cover the side wall ends completely
      start: [-halfW - thickness * 0.5, halfD],
      end: [halfW + thickness * 0.5, halfD],
      thickness,
      subObjects: level === 0 ? [
        {
          id: `door-main-${level}`,
          type: 'door',
          position: (width + thickness) / 2, // centered on front wall
          width: 0.9,
          height: 2.0,
          color: '#8B4513',
        }
      ] : [],
    },
    {
      id: 'wall-right',
      // Shortened by half-thickness at each end to butt perfectly against front/back wall inner faces
      start: [halfW, halfD - thickness * 0.5],
      end: [halfW, -halfD + thickness * 0.5],
      thickness,
      subObjects: [
        {
          id: `window-side-${level}`,
          type: 'window',
          position: (depth - thickness) / 2, // centered on the shortened side wall
          width: 1.0,
          height: 1.0,
          color: '#ffffff',
        }
      ],
    },
    {
      id: 'wall-back',
      // Extended by half-thickness at both ends to cover the side wall ends completely
      start: [halfW + thickness * 0.5, -halfD],
      end: [-halfW - thickness * 0.5, -halfD],
      thickness,
      subObjects: [],
    },
    {
      id: 'wall-left',
      // Shortened by half-thickness at each end to butt perfectly against front/back wall inner faces
      start: [-halfW, -halfD + thickness * 0.5],
      end: [-halfW, halfD - thickness * 0.5],
      thickness,
      subObjects: [],
    },
  ];
};

export const recalculateWallCoordinates = (
  width: number,
  depth: number,
  walls: Wall[]
): Wall[] => {
  const halfW = width / 2;
  const halfD = depth / 2;

  const getT = (id: string) => walls.find(w => w.id === id)?.thickness ?? 0.15;
  const T_front = getT('wall-front');
  const T_back = getT('wall-back');
  const T_left = getT('wall-left');
  const T_right = getT('wall-right');

  return walls.map((wall) => {
    let start: [number, number] = [0, 0];
    let end: [number, number] = [0, 0];

    switch (wall.id) {
      case 'wall-front':
        start = [-halfW - T_left * 0.5, halfD];
        end = [halfW + T_right * 0.5, halfD];
        break;
      case 'wall-right':
        start = [halfW, halfD - T_front * 0.5];
        end = [halfW, -halfD + T_back * 0.5];
        break;
      case 'wall-back':
        start = [halfW + T_right * 0.5, -halfD];
        end = [-halfW - T_left * 0.5, -halfD];
        break;
      case 'wall-left':
        start = [-halfW, -halfD + T_back * 0.5];
        end = [-halfW, halfD - T_front * 0.5];
        break;
    }

    return {
      ...wall,
      start,
      end,
    };
  });
};

function parseWallTarget(wallId: string) {
  const isInternal = wallId.startsWith('internal-');
  const hasFloorPrefix = !isInternal && wallId.includes('floor-');
  const floorId = hasFloorPrefix ? wallId.substring(0, wallId.indexOf('-wall-')) : null;
  const cleanWallId = hasFloorPrefix ? wallId.substring(wallId.indexOf('wall-')) : wallId;
  return { isInternal, floorId, cleanWallId };
}

function clampOuterWallSubObject(
  obj: SubObject,
  wall: Wall,
  floorLevel: number,
  totalFloors: number,
  dimensions: Dimensions,
  roof: RoofConfig,
  floorHeight?: number,
  joistHeight?: number
): SubObject {
  const wallLength = getWallLength(wall);
  const topPlateCount: 1 | 2 = floorLevel === totalFloors - 1 && !isRoofFloorEnabled(roof) ? 1 : 2;
  return clampSubObject(
    obj,
    wallLength,
    wall.thickness,
    (pos) => getOuterWallHeightAt(wall, pos, wallLength, floorLevel, totalFloors, dimensions, roof, floorHeight, joistHeight),
    undefined,
    topPlateCount
  );
}

function clampInternalWallSubObject(
  obj: SubObject,
  wall: InternalWall,
  floorLevel: number,
  totalFloors: number,
  dimensions: Dimensions,
  roof: RoofConfig,
  outerWallThickness = 0.15,
  floorHeight?: number,
  joistHeight?: number
): SubObject {
  const wallLength = getWallLength(wall);
  const wallThickness = getInternalWallThickness(wall);
  const hasRoofFloor = isRoofFloorEnabled(roof);
  const isTopFloor = floorLevel === totalFloors - 1;
  const topPlateCount: 1 | 2 = isTopFloor && !hasRoofFloor ? 1 : 2;
  const effectiveFloorHeight = floorHeight ?? dimensions.heightPerFloor;
  const baseHeight = getFloorWallBaseHeight(floorLevel, totalFloors, effectiveFloorHeight, hasRoofFloor, joistHeight);
  const ux = wallLength > 1e-6 ? (wall.end[0] - wall.start[0]) / wallLength : 1;

  return clampSubObject(
    obj,
    wallLength,
    wallThickness,
    (pos) => {
      if (isTopFloor && !hasRoofFloor) {
        const wx = wall.start[0] + pos * ux;
        return getRoofUndersideLocalHeight(wx, dimensions, roof, outerWallThickness, effectiveFloorHeight);
      }
      return baseHeight;
    },
    wall.timberSize.thickness,
    topPlateCount
  );
}

function rescaleInternalWallsForBounds(
  internalWalls: InternalWall[] | undefined,
  oldBounds: { limitX: number; limitZ: number },
  newBounds: { limitX: number; limitZ: number },
  floorLevel: number,
  totalFloors: number,
  dimensions: Dimensions,
  roof: RoofConfig,
  outerWallThickness: number,
  floorHeight?: number,
  joistHeight?: number
): InternalWall[] | undefined {
  if (!internalWalls) return undefined;
  const scaleCoord = (val: number, oldLim: number, newLim: number) =>
    oldLim > 1e-6 ? Math.max(-newLim, Math.min(newLim, (val / oldLim) * newLim)) : val;

  return internalWalls.map((iw) => {
    const start: [number, number] = [
      scaleCoord(iw.start[0], oldBounds.limitX, newBounds.limitX),
      scaleCoord(iw.start[1], oldBounds.limitZ, newBounds.limitZ),
    ];
    const end: [number, number] = [
      scaleCoord(iw.end[0], oldBounds.limitX, newBounds.limitX),
      scaleCoord(iw.end[1], oldBounds.limitZ, newBounds.limitZ),
    ];
    const resized = { ...iw, start, end };
    return {
      ...resized,
      subObjects: resized.subObjects.map((obj) =>
        clampInternalWallSubObject(
          obj,
          resized,
          floorLevel,
          totalFloors,
          dimensions,
          roof,
          outerWallThickness,
          floorHeight,
          joistHeight
        )
      ),
    };
  });
}

function applyDimensionsChange(state: ProjectState, newDims: Dimensions): Partial<ProjectState> {
  const totalFloors = state.floors.length;
  const oldBounds = getInteriorRoomBounds(state.dimensions, state.wallLayers);
  const newBounds = getInteriorRoomBounds(newDims, state.wallLayers);
  const outerT = state.wallLayers.outer + state.wallLayers.middle + state.wallLayers.inner;

  const newFloors = state.floors.map((floor) => {
    const floorH = getFloorHeight(floor, newDims);
    const joistHeight = getJoistHeightAboveFloor(floor.level, state.floors, state.roof, state.structuralConfig);
    const relocatedWalls = recalculateWallCoordinates(newDims.width, newDims.depth, floor.walls);
    const updatedWalls = relocatedWalls.map((wall) => ({
      ...wall,
      subObjects: wall.subObjects.map((obj) =>
        clampOuterWallSubObject(obj, wall, floor.level, totalFloors, newDims, state.roof, floorH, joistHeight)
      ),
    }));

    const updatedInternalWalls = rescaleInternalWallsForBounds(
      floor.internalWalls,
      oldBounds,
      newBounds,
      floor.level,
      totalFloors,
      newDims,
      state.roof,
      outerT,
      floorH,
      joistHeight
    );

    const updatedOpening = floor.floorOpening
      ? clampOpeningRect(floor.floorOpening, newDims.width, newDims.depth)
      : undefined;

    return {
      ...floor,
      walls: updatedWalls,
      internalWalls: updatedInternalWalls,
      floorOpening: updatedOpening,
    };
  });

  const updatedRoofOpening = state.roof.roofOpening
    ? clampOpeningRect(state.roof.roofOpening, newDims.width, newDims.depth)
    : undefined;

  return {
    dimensions: newDims,
    floors: newFloors,
    roof: { ...state.roof, roofOpening: updatedRoofOpening },
  };
}

function applyWallLayersChange(
  state: ProjectState,
  newLayers: WallLayersConfig,
  wallPreset: ProjectState['wallPreset']
): Partial<ProjectState> {
  const totalThickness = newLayers.outer + newLayers.middle + newLayers.inner;
  const totalFloors = state.floors.length;
  const oldBounds = getInteriorRoomBounds(state.dimensions, state.wallLayers);
  const newBounds = getInteriorRoomBounds(state.dimensions, newLayers);

  const updatedFloors = state.floors.map((floor) => {
    const floorH = getFloorHeight(floor, state.dimensions);
    const joistHeight = getJoistHeightAboveFloor(floor.level, state.floors, state.roof, state.structuralConfig);
    const thickenedWalls = floor.walls.map((wall) => ({
      ...wall,
      thickness: totalThickness,
    }));
    const relocatedWalls = recalculateWallCoordinates(
      state.dimensions.width,
      state.dimensions.depth,
      thickenedWalls
    );
    const finalWalls = relocatedWalls.map((wall) => {
      const wallLength = getWallLength(wall);
      return {
        ...wall,
        subObjects: wall.subObjects.map((obj) => {
          const { width, position } = clampSubObjectHorizontal(
            obj.width,
            obj.position,
            wallLength,
            wall.thickness
          );
          return { ...obj, width, position };
        }),
      };
    });

    const updatedInternalWalls = rescaleInternalWallsForBounds(
      floor.internalWalls,
      oldBounds,
      newBounds,
      floor.level,
      totalFloors,
      state.dimensions,
      state.roof,
      totalThickness,
      floorH,
      joistHeight
    );

    return {
      ...floor,
      walls: finalWalls,
      internalWalls: updatedInternalWalls,
    };
  });

  return {
    wallPreset,
    wallLayers: newLayers,
    floors: updatedFloors,
  };
}

interface ProjectStore extends ProjectState {
  // Actions
  setBuildingType: (type: BuildingType) => void;
  setDimensions: (dimensions: Partial<Dimensions>) => void;
  setRoofConfig: (config: Partial<RoofConfig>) => void;
  setFoundationConfig: (config: Partial<FoundationConfig>) => void;
  updateUIState: (state: Partial<UIState>) => void;
  addFloor: () => void;
  removeLastFloor: () => void;
  setFloorHeight: (floorId: string, height: number | undefined) => void;
  setFloorJoistHeight: (floorId: string, joistHeight: number | undefined) => void;
  selectObject: (id: string | null, type: UIState['selectedType']) => void;

  // Custom functions to add/modify objects
  updateSubObject: (wallId: string, subObjectId: string, updates: Partial<SubObject>) => void;
  addSubObject: (wallId: string, type: 'window' | 'door' | 'opening') => void;
  removeSubObject: (wallId: string, subObjectId: string) => void;
  setFloorOpening: (floorId: string, opening: Floor['floorOpening'] | null) => void;
  setWallLayers: (layers: Partial<WallLayersConfig>) => void;
  setWallPreset: (preset: 'custom' | 'diffusion_open' | 'diffusion_closed') => void;
  addInternalWall: (floorId: string, start?: [number, number], end?: [number, number]) => void;
  removeInternalWall: (floorId: string, wallId: string) => void;
  updateInternalWall: (floorId: string, wallId: string, updates: Partial<InternalWall>) => void;
  setStructuralConfig: (config: Partial<StructuralConfig>) => void;
  setTopCoverConfig: (config: Partial<TopCoverConfig>) => void;
  setWallCoversConfig: (side: 'external' | 'internal', config: Partial<SideCoverConfig>) => void;
  setRoofCoversConfig: (config: Partial<RoofCoversConfig>) => void;
  setInsulationConfig: (config: Partial<InsulationConfig>) => void;
  loadProject: (project: Partial<ProjectState>) => void;
  resetProject: () => void;

  // Dragging actions
  startDragging: (id: string, type: UIState['draggedType'], offset?: [number, number] | null) => void;
  stopDragging: () => void;
  updateDragPosition: (point: [number, number, number]) => void;
}

const INITIAL_PROJECT_STATE = {
  buildingType: 'garden_saddle' as BuildingType,
  dimensions: {
    width: 4.0,
    depth: 3.0,
    heightPerFloor: DEFAULT_FLOOR_HEIGHT,
  },
  roof: {
    type: 'saddle' as const,
    inclination: 25,
    overhang: 0.3,
    gableOverhang: 0.3,
    collarTieHeight: 0.6,
    saddleStyle: 'collar_tie' as const,
    flatStyle: 'empty' as const,
    atticWidthRatio: 0.5,
    monopitchStudCount: 3,
    hasRoofFloor: true,
    thickness: 0.14,
    constructionWidth: 0.1,
  },
  foundation: {
    type: 'slab' as const,
  },
  wallLayers: {
    outer: 0.02,
    middle: 0.10,
    inner: 0.03,
  },
  wallPreset: 'custom' as const,
  structuralConfig: {
    wallBlocking: false,
    floorBlocking: false,
    floorJoistHeight: DEFAULT_JOIST_HEIGHT,
    showDimensionsOnDrag: true,
  },
  topCover: {
    material: 'shingles' as const,
    width: 1.0,
    height: 0.33,
    visibleWidth: 1.0,
    visibleHeight: 0.145,
    sheetingMaterial: 'osb_1250' as const,
    sheetingThickness: 0.015,
  },
  wallCovers: {
    external: {
      material: 'rhombus' as const,
      width: 0.09,
      length: 4.0,
      thickness: 0.02,
      gap: 0.01,
    },
    internal: {
      material: 'osb_1250' as const,
      width: 1.25,
      length: 2.50,
      thickness: 0.012,
    },
  },
  roofCovers: DEFAULT_ROOF_COVERS,
  insulation: DEFAULT_INSULATION_CONFIG,
  uiState: {
    selectedId: null,
    selectedType: null,
    seeThroughMode: 'solid' as const,
    currentFloorView: -1, // -1 means see all floors
    isDragging: false,
    draggedId: null,
    draggedType: null,
    showHelpModal: false,
  }
};

export const useProjectStore = create<ProjectStore>()(
  persist(
    (set) => ({
      ...INITIAL_PROJECT_STATE,
      floors: [
        {
          id: 'floor-0',
          level: 0,
          walls: createOuterWalls(4.0, 3.0, 0.15, 0),
        }
      ],

      setBuildingType: (type) => set((state) => {
        const isSaddle = type === 'garden_saddle' || type === 'playhouse' || type === 'tiny_house';
        return {
          buildingType: type,
          roof: {
            ...state.roof,
            type: isSaddle ? 'saddle' : 'flat',
          }
        };
      }),

      setDimensions: (dims) => set((state) => {
        const newDims = { ...state.dimensions, ...dims };
        return applyDimensionsChange(state, newDims);
      }),

      setRoofConfig: (config) => set((state) => {
        const nextRoof = { ...state.roof, ...config };
        const totalFloors = state.floors.length;
        const outerT = state.wallLayers.outer + state.wallLayers.middle + state.wallLayers.inner;
        const nextFloors = state.floors.map((floor) => {
          if (floor.level !== totalFloors - 1) return floor;
          const floorH = getFloorHeight(floor, state.dimensions);
          const joistHeight = getJoistHeightAboveFloor(floor.level, state.floors, nextRoof, state.structuralConfig);
          return {
            ...floor,
            walls: floor.walls.map((wall) => ({
              ...wall,
              subObjects: wall.subObjects.map((obj) =>
                clampOuterWallSubObject(obj, wall, floor.level, totalFloors, state.dimensions, nextRoof, floorH, joistHeight)
              ),
            })),
            internalWalls: (floor.internalWalls || []).map((wall) => ({
              ...wall,
              subObjects: wall.subObjects.map((obj) =>
                clampInternalWallSubObject(obj, wall, floor.level, totalFloors, state.dimensions, nextRoof, outerT, floorH, joistHeight)
              ),
            })),
          };
        });
        const clearRoofFloorSel = !isRoofFloorEnabled(nextRoof) && state.uiState.selectedId === 'floor-roof';
        return {
          roof: nextRoof,
          floors: nextFloors,
          ...(clearRoofFloorSel
            ? { uiState: { ...state.uiState, selectedId: null, selectedType: null } }
            : {}),
        };
      }),

      setFoundationConfig: (config) => set((state) => ({
        foundation: { ...state.foundation, ...config }
      })),

      setTopCoverConfig: (config) => set((state) => ({
        topCover: { ...state.topCover, ...config }
      })),

      setWallCoversConfig: (side, config) => set((state) => ({
        wallCovers: {
          ...state.wallCovers,
          [side]: { ...state.wallCovers[side], ...config }
        }
      })),

      setRoofCoversConfig: (config) => set((state) => ({
        roofCovers: { ...state.roofCovers, ...config }
      })),

      setInsulationConfig: (config) => set((state) => ({
        insulation: { ...(state.insulation || DEFAULT_INSULATION_CONFIG), ...config }
      })),

      updateUIState: (uiUpdates) => set((state) => ({
        uiState: { ...state.uiState, ...uiUpdates }
      })),

      addFloor: () => set((state) => {
        const nextLevel = state.floors.length;
        const T = state.wallLayers.outer + state.wallLayers.middle + state.wallLayers.inner;
        const newFloor: Floor = {
          id: `floor-${nextLevel}`,
          level: nextLevel,
          walls: createOuterWalls(state.dimensions.width, state.dimensions.depth, T, nextLevel),
          internalWalls: [],
        };
        return {
          floors: [...state.floors, newFloor]
        };
      }),

      removeLastFloor: () => set((state) => {
        if (state.floors.length <= 1) return {}; // Keep ground floor
        return {
          floors: state.floors.slice(0, -1),
          uiState: {
            ...state.uiState,
            selectedId: state.uiState.selectedId?.startsWith(`floor-${state.floors.length - 1}`) ? null : state.uiState.selectedId
          }
        };
      }),

      setFloorHeight: (floorId, height) => set((state) => {
        const clampedHeight =
          height === undefined || !Number.isFinite(height)
            ? undefined
            : Math.max(MIN_FLOOR_HEIGHT, Math.min(5.0, height));
        const totalFloors = state.floors.length;
        const outerT = state.wallLayers.outer + state.wallLayers.middle + state.wallLayers.inner;

        return {
          floors: state.floors.map((floor) => {
            if (floor.id !== floorId) return floor;
            const nextFloor = { ...floor, height: clampedHeight };
            const floorH = getFloorHeight(nextFloor, state.dimensions);
            const joistHeight = getJoistHeightAboveFloor(floor.level, state.floors, state.roof, state.structuralConfig);
            return {
              ...nextFloor,
              walls: floor.walls.map((wall) => ({
                ...wall,
                subObjects: wall.subObjects.map((obj) =>
                  clampOuterWallSubObject(obj, wall, floor.level, totalFloors, state.dimensions, state.roof, floorH, joistHeight)
                ),
              })),
              internalWalls: (floor.internalWalls || []).map((wall) => ({
                ...wall,
                subObjects: wall.subObjects.map((obj) =>
                  clampInternalWallSubObject(obj, wall, floor.level, totalFloors, state.dimensions, state.roof, outerT, floorH, joistHeight)
                ),
              })),
            };
          }),
        };
      }),

      setFloorJoistHeight: (floorId, joistHeight) => set((state) => {
        const clamped =
          joistHeight === undefined || !Number.isFinite(joistHeight)
            ? undefined
            : Math.max(0.06, Math.min(0.4, joistHeight));
        const totalFloors = state.floors.length;
        const outerT = state.wallLayers.outer + state.wallLayers.middle + state.wallLayers.inner;

        const nextRoof =
          floorId === 'floor-roof'
            ? { ...state.roof, roofFloorJoistHeight: clamped }
            : state.roof;

        const updatedFloorDefs =
          floorId === 'floor-roof'
            ? state.floors
            : state.floors.map((f) => (f.id === floorId ? { ...f, joistHeight: clamped } : f));

        const reclampedFloors = updatedFloorDefs.map((floor) => {
          const floorH = getFloorHeight(floor, state.dimensions);
          const joistAbove = getJoistHeightAboveFloor(floor.level, updatedFloorDefs, nextRoof, state.structuralConfig);
          return {
            ...floor,
            walls: floor.walls.map((wall) => ({
              ...wall,
              subObjects: wall.subObjects.map((obj) =>
                clampOuterWallSubObject(obj, wall, floor.level, totalFloors, state.dimensions, nextRoof, floorH, joistAbove)
              ),
            })),
            internalWalls: (floor.internalWalls || []).map((wall) => ({
              ...wall,
              subObjects: wall.subObjects.map((obj) =>
                clampInternalWallSubObject(obj, wall, floor.level, totalFloors, state.dimensions, nextRoof, outerT, floorH, joistAbove)
              ),
            })),
          };
        });

        return {
          roof: nextRoof,
          floors: reclampedFloors,
        };
      }),

      selectObject: (id, type) => set((state) => ({
        uiState: {
          ...state.uiState,
          selectedId: id,
          selectedType: type
        }
      })),

      updateSubObject: (wallId, subObjectId, updates) => set((state) => {
        const { isInternal, floorId, cleanWallId } = parseWallTarget(wallId);
        const totalFloors = state.floors.length;

        const updatedFloors = state.floors.map((floor) => {
          if (!isInternal && floorId && floor.id !== floorId) return floor;
          const floorH = getFloorHeight(floor, state.dimensions);
          const joistHeight = getJoistHeightAboveFloor(floor.level, state.floors, state.roof, state.structuralConfig);
          return {
            ...floor,
            walls: floor.walls.map((wall) => {
              if (wall.id !== cleanWallId) return wall;
              return {
                ...wall,
                subObjects: wall.subObjects.map((obj) =>
                  obj.id === subObjectId
                    ? clampOuterWallSubObject({ ...obj, ...updates }, wall, floor.level, totalFloors, state.dimensions, state.roof, floorH, joistHeight)
                    : obj
                ),
              };
            }),
            internalWalls: (floor.internalWalls || []).map((wall) => {
              if (wall.id !== wallId) return wall;
              return {
                ...wall,
                subObjects: wall.subObjects.map((obj) =>
                  obj.id === subObjectId
                    ? clampInternalWallSubObject(
                        { ...obj, ...updates },
                        wall,
                        floor.level,
                        totalFloors,
                        state.dimensions,
                        state.roof,
                        getOuterWallThickness(state),
                        floorH,
                        joistHeight
                      )
                    : obj
                ),
              };
            }),
          };
        });
        return { floors: updatedFloors };
      }),

      addSubObject: (wallId, type) => set((state) => {
        const { isInternal, floorId, cleanWallId } = parseWallTarget(wallId);
        const totalFloors = state.floors.length;

        const id = `${type}-${Date.now()}`;
        const baseObj: SubObject = {
          id,
          type,
          position: 1.0,
          width: type === 'door' ? 0.9 : 1.0,
          height: type === 'window' ? 1.0 : 2.0,
          elevation: type === 'window' ? 0.9 : 0,
          color: type === 'door' ? '#8B4513' : type === 'opening' ? '#222222' : '#ffffff',
        };

        const updatedFloors = state.floors.map((floor) => {
          if (!isInternal && floorId && floor.id !== floorId) return floor;
          const floorH = getFloorHeight(floor, state.dimensions);
          const joistHeight = getJoistHeightAboveFloor(floor.level, state.floors, state.roof, state.structuralConfig);
          return {
            ...floor,
            walls: floor.walls.map((wall) => {
              if (wall.id !== cleanWallId) return wall;
              const clamped = clampOuterWallSubObject(baseObj, wall, floor.level, totalFloors, state.dimensions, state.roof, floorH, joistHeight);
              return { ...wall, subObjects: [...wall.subObjects, clamped] };
            }),
            internalWalls: (floor.internalWalls || []).map((wall) => {
              if (wall.id !== wallId) return wall;
              const clamped = clampInternalWallSubObject(
                baseObj,
                wall,
                floor.level,
                totalFloors,
                state.dimensions,
                state.roof,
                getOuterWallThickness(state),
                floorH,
                joistHeight
              );
              return { ...wall, subObjects: [...wall.subObjects, clamped] };
            }),
          };
        });

        return {
          floors: updatedFloors,
          uiState: {
            ...state.uiState,
            selectedId: id,
            selectedType: 'subObject'
          }
        };
      }),

      removeSubObject: (wallId, subObjectId) => set((state) => {
        const { isInternal, floorId, cleanWallId } = parseWallTarget(wallId);

        const updatedFloors = state.floors.map((floor) => {
          if (!isInternal && floorId && floor.id !== floorId) return floor;
          return {
            ...floor,
            walls: floor.walls.map((wall) =>
              wall.id !== cleanWallId
                ? wall
                : { ...wall, subObjects: wall.subObjects.filter((obj) => obj.id !== subObjectId) }
            ),
            internalWalls: (floor.internalWalls || []).map((wall) =>
              wall.id !== wallId
                ? wall
                : { ...wall, subObjects: wall.subObjects.filter((obj) => obj.id !== subObjectId) }
            ),
          };
        });

        return {
          floors: updatedFloors,
          uiState: {
            ...state.uiState,
            selectedId: state.uiState.selectedId === subObjectId ? null : state.uiState.selectedId,
            selectedType: state.uiState.selectedId === subObjectId ? null : state.uiState.selectedType
          }
        };
      }),

      startDragging: (id, type, offset = null) => set((state) => ({
        uiState: {
          ...state.uiState,
          isDragging: true,
          draggedId: id,
          draggedType: type,
          dragOffset: offset,
        }
      })),

      stopDragging: () => set((state) => ({
        uiState: {
          ...state.uiState,
          isDragging: false,
          draggedId: null,
          draggedType: null,
          dragOffset: null,
        }
      })),

      updateDragPosition: (point) => set((state) => {
        const { draggedId, draggedType } = state.uiState;
        if (!draggedId || !draggedType) return {};

        if (
          draggedType === 'internalWall' ||
          draggedType === 'internalWallStart' ||
          draggedType === 'internalWallEnd' ||
          draggedType === 'internalWallRotate'
        ) {
          let foundFloor: Floor | null = null;
          let foundWall: InternalWall | null = null;

          for (const floor of state.floors) {
            const w = floor.internalWalls?.find((item) => item.id === draggedId);
            if (w) {
              foundFloor = floor;
              foundWall = w;
              break;
            }
          }

          if (!foundFloor || !foundWall) return {};

          const [x, , z] = point;
          const { limitX, limitZ } = getInteriorRoomBounds(state.dimensions, state.wallLayers);
          const otherWalls = foundFloor.internalWalls || [];

          let finalStartX = foundWall.start[0];
          let finalStartZ = foundWall.start[1];
          let finalEndX = foundWall.end[0];
          let finalEndZ = foundWall.end[1];
          let nextUnsnappedAngle = 0;

          if (draggedType === 'internalWall') {
            const [offsetStartX, offsetStartZ] = state.uiState.dragOffset || [0, 0];
            let tx = x + offsetStartX - foundWall.start[0];
            let tz = z + offsetStartZ - foundWall.start[1];

            if (foundWall.start[0] + tx < -limitX) tx = -limitX - foundWall.start[0];
            if (foundWall.start[0] + tx > limitX) tx = limitX - foundWall.start[0];
            if (foundWall.end[0] + tx < -limitX) tx = -limitX - foundWall.end[0];
            if (foundWall.end[0] + tx > limitX) tx = limitX - foundWall.end[0];

            if (foundWall.start[1] + tz < -limitZ) tz = -limitZ - foundWall.start[1];
            if (foundWall.start[1] + tz > limitZ) tz = limitZ - foundWall.start[1];
            if (foundWall.end[1] + tz < -limitZ) tz = -limitZ - foundWall.end[1];
            if (foundWall.end[1] + tz > limitZ) tz = limitZ - foundWall.end[1];

            const candStart: [number, number] = [foundWall.start[0] + tx, foundWall.start[1] + tz];
            const candEnd: [number, number] = [foundWall.end[0] + tx, foundWall.end[1] + tz];

            // Ensure wall stays structurally connected to outer or adjacent internal walls
            const startConnected = isPointOnStructuralWall(candStart, limitX, limitZ, otherWalls, foundWall.id);
            const endConnected = isPointOnStructuralWall(candEnd, limitX, limitZ, otherWalls, foundWall.id);

            if (!startConnected && !endConnected) {
              const angle = Math.atan2(candEnd[1] - candStart[1], candEnd[0] - candStart[0]);
              const clipped = clipLineToRoomBounds(
                (candStart[0] + candEnd[0]) / 2,
                (candStart[1] + candEnd[1]) / 2,
                angle,
                limitX,
                limitZ
              );
              [finalStartX, finalStartZ] = clipped.start;
              [finalEndX, finalEndZ] = clipped.end;
            } else {
              [finalStartX, finalStartZ] = candStart;
              [finalEndX, finalEndZ] = candEnd;
            }
          } else if (draggedType === 'internalWallStart') {
            const snapped = snapEndpointToStructuralWalls(x, z, limitX, limitZ, otherWalls, foundWall.id);
            if (Math.hypot(finalEndX - snapped[0], finalEndZ - snapped[1]) >= 0.2) {
              [finalStartX, finalStartZ] = snapped;
            }
          } else if (draggedType === 'internalWallEnd') {
            const snapped = snapEndpointToStructuralWalls(x, z, limitX, limitZ, otherWalls, foundWall.id);
            if (Math.hypot(snapped[0] - finalStartX, snapped[1] - finalStartZ) >= 0.2) {
              [finalEndX, finalEndZ] = snapped;
            }
          } else if (draggedType === 'internalWallRotate') {
            const cx = (foundWall.start[0] + foundWall.end[0]) / 2;
            const cz = (foundWall.start[1] + foundWall.end[1]) / 2;
            const dx = foundWall.end[0] - foundWall.start[0];
            const dz = foundWall.end[1] - foundWall.start[1];
            const wallAngle = Math.atan2(dz, dx);

            const lastMouseAngle = state.uiState.dragOffset ? state.uiState.dragOffset[0] : Math.atan2(z - cz, x - cx);
            const lastUnsnappedWallAngle =
              state.uiState.dragOffset && state.uiState.dragOffset[2] !== undefined
                ? state.uiState.dragOffset[2]
                : wallAngle;

            const currentAngle = Math.atan2(z - cz, x - cx);
            nextUnsnappedAngle = lastUnsnappedWallAngle + (currentAngle - lastMouseAngle);

            const snapAngle = Math.PI / 8; // 22.5 degrees
            const snappedAngle = Math.round(nextUnsnappedAngle / snapAngle) * snapAngle;
            const clipped = clipLineToRoomBounds(cx, cz, snappedAngle, limitX, limitZ);
            [finalStartX, finalStartZ] = clipped.start;
            [finalEndX, finalEndZ] = clipped.end;
          }

          const newLength = Math.hypot(finalEndX - finalStartX, finalEndZ - finalStartZ);
          const wallThickness = getInternalWallThickness(foundWall);
          const adjustedSubObjects = foundWall.subObjects.map((obj) => {
            const { position } = clampSubObjectHorizontal(obj.width, obj.position, newLength, wallThickness);
            return { ...obj, position };
          });

          const updatedFloors = state.floors.map((floor) => {
            if (floor.id !== foundFloor!.id) return floor;
            return {
              ...floor,
              internalWalls: (floor.internalWalls || []).map((w) =>
                w.id !== foundWall!.id
                  ? w
                  : {
                      ...w,
                      start: [finalStartX, finalStartZ] as [number, number],
                      end: [finalEndX, finalEndZ] as [number, number],
                      subObjects: adjustedSubObjects,
                    }
              ),
            };
          });

          const newCx = (finalStartX + finalEndX) / 2;
          const newCz = (finalStartZ + finalEndZ) / 2;
          const updatedAngle = Math.atan2(z - newCz, x - newCx);

          return {
            floors: updatedFloors,
            uiState: {
              ...state.uiState,
              dragOffset:
                draggedType === 'internalWallRotate'
                  ? [updatedAngle, state.uiState.dragOffset ? state.uiState.dragOffset[1] : 0, nextUnsnappedAngle]
                  : state.uiState.dragOffset,
            },
          };
        }

        if (draggedType === 'subObject') {
          let foundFloor: Floor | null = null;
          let foundWall: Wall | InternalWall | null = null;
          let foundObj: SubObject | null = null;
          let isInternal = false;

          for (const floor of state.floors) {
            for (const wall of floor.walls) {
              const obj = wall.subObjects.find((o) => o.id === draggedId);
              if (obj) {
                foundFloor = floor;
                foundWall = wall;
                foundObj = obj;
                break;
              }
            }
            if (foundObj) break;

            for (const wall of floor.internalWalls || []) {
              const obj = wall.subObjects.find((o) => o.id === draggedId);
              if (obj) {
                foundFloor = floor;
                foundWall = wall;
                foundObj = obj;
                isInternal = true;
                break;
              }
            }
            if (foundObj) break;
          }

          if (!foundFloor || !foundWall || !foundObj) return {};

          const [startX, startZ] = foundWall.start;
          const [endX, endZ] = foundWall.end;
          const dx = endX - startX;
          const dz = endZ - startZ;
          const length = Math.hypot(dx, dz);
          if (length < 0.001) return {};

          const [x, y, z] = point;
          const pos = ((x - startX) * dx + (z - startZ) * dz) / length;
          const floorBaseY = getFloorBaseElevation(state.floors, foundFloor.level, state.dimensions, state.structuralConfig);
          const floorH = getFloorHeight(foundFloor, state.dimensions);
          const joistHeight = getJoistHeightAboveFloor(foundFloor.level, state.floors, state.roof, state.structuralConfig);
          const localY = y - floorBaseY;
          const targetElevation = localY - foundObj.height / 2;

          const candidate: SubObject = {
            ...foundObj,
            position: pos,
            elevation: targetElevation,
          };

          const totalFloors = state.floors.length;
          const clamped = isInternal
            ? clampInternalWallSubObject(
                candidate,
                foundWall as InternalWall,
                foundFloor.level,
                totalFloors,
                state.dimensions,
                state.roof,
                getOuterWallThickness(state),
                floorH,
                joistHeight
              )
            : clampOuterWallSubObject(
                candidate,
                foundWall as Wall,
                foundFloor.level,
                totalFloors,
                state.dimensions,
                state.roof,
                floorH,
                joistHeight
              );

          const updatedFloors = state.floors.map((floor) => {
            if (floor.id !== foundFloor!.id) return floor;
            return {
              ...floor,
              walls: floor.walls.map((wall) =>
                wall.id !== foundWall!.id
                  ? wall
                  : {
                      ...wall,
                      subObjects: wall.subObjects.map((obj) =>
                        obj.id === draggedId ? { ...obj, position: clamped.position, elevation: clamped.elevation } : obj
                      ),
                    }
              ),
              internalWalls: (floor.internalWalls || []).map((wall) =>
                wall.id !== foundWall!.id
                  ? wall
                  : {
                      ...wall,
                      subObjects: wall.subObjects.map((obj) =>
                        obj.id === draggedId ? { ...obj, position: clamped.position, elevation: clamped.elevation } : obj
                      ),
                    }
              ),
            };
          });

          return { floors: updatedFloors };
        }

        if (draggedType === 'wallHandle') {
          const [x, , z] = point;
          if (draggedId.endsWith('wall-front') || draggedId.endsWith('wall-back')) {
            const newDepth = Math.round(Math.max(1.5, Math.min(15, Math.abs(z) * 2)) * 10) / 10;
            return applyDimensionsChange(state, { ...state.dimensions, depth: newDepth });
          }
          if (draggedId.endsWith('wall-left') || draggedId.endsWith('wall-right')) {
            const newWidth = Math.round(Math.max(1.5, Math.min(15, Math.abs(x) * 2)) * 10) / 10;
            return applyDimensionsChange(state, { ...state.dimensions, width: newWidth });
          }
        }

        return {};
      }),

      setFloorOpening: (floorId, opening) => set((state) => {
        if (!opening) {
          return {
            floors: state.floors.map((f) => (f.id === floorId ? { ...f, floorOpening: undefined } : f))
          };
        }

        const clamped = clampOpeningRect(opening, state.dimensions.width, state.dimensions.depth);

        return {
          floors: state.floors.map((floor) =>
            floor.id !== floorId ? floor : { ...floor, floorOpening: clamped }
          )
        };
      }),

      addInternalWall: (floorId, start, end) => set((state) => {
        const id = `internal-${floorId}-${Date.now()}`;
        const { limitX, limitZ } = getInteriorRoomBounds(state.dimensions, state.wallLayers);
        const floor = state.floors.find((f) => f.id === floorId);
        const existingCount = floor?.internalWalls?.length ?? 0;
        // Stagger Z offset slightly if multiple partitions are added, always spanning left-wall to right-wall
        const defaultZ = Math.max(-limitZ + 0.3, Math.min(limitZ - 0.3, existingCount * 0.4));
        const newInternalWall: InternalWall = {
          id,
          start: start || [-limitX, defaultZ],
          end: end || [limitX, defaultZ],
          timberSize: { thickness: 0.04, width: 0.07 },
          liningThickness: 0.0125,
          subObjects: [],
        };

        return {
          floors: state.floors.map((floor) =>
            floor.id !== floorId
              ? floor
              : { ...floor, internalWalls: [...(floor.internalWalls || []), newInternalWall] }
          ),
          uiState: {
            ...state.uiState,
            selectedId: id,
            selectedType: 'wall'
          }
        };
      }),

      removeInternalWall: (floorId, wallId) => set((state) => ({
        floors: state.floors.map((floor) =>
          floor.id !== floorId
            ? floor
            : { ...floor, internalWalls: (floor.internalWalls || []).filter((w) => w.id !== wallId) }
        ),
        uiState: {
          ...state.uiState,
          selectedId: state.uiState.selectedId === wallId ? null : state.uiState.selectedId,
          selectedType: state.uiState.selectedId === wallId ? null : state.uiState.selectedType,
        }
      })),

      updateInternalWall: (floorId, wallId, updates) => set((state) => ({
        floors: state.floors.map((floor) =>
          floor.id !== floorId
            ? floor
            : {
                ...floor,
                internalWalls: (floor.internalWalls || []).map((w) =>
                  w.id !== wallId ? w : { ...w, ...updates }
                ),
              }
        )
      })),

      setWallLayers: (layers) => set((state) => {
        const newLayers = { ...state.wallLayers, ...layers };
        return applyWallLayersChange(state, newLayers, 'custom');
      }),

      setWallPreset: (preset) => set((state) => {
        let newLayers = { ...state.wallLayers };
        if (preset === 'diffusion_open') {
          newLayers = { outer: 0.02, middle: 0.10, inner: 0.015 };
        } else if (preset === 'diffusion_closed') {
          newLayers = { outer: 0.035, middle: 0.10, inner: 0.00 };
        }
        return applyWallLayersChange(state, newLayers, preset);
      }),

      setStructuralConfig: (config) => set((state) => {
        const nextConfig = { ...state.structuralConfig, ...config };
        if (config.floorJoistHeight === undefined) {
          return { structuralConfig: nextConfig };
        }
        const totalFloors = state.floors.length;
        const outerT = state.wallLayers.outer + state.wallLayers.middle + state.wallLayers.inner;
        return {
          structuralConfig: nextConfig,
          floors: state.floors.map((floor) => {
            const floorH = getFloorHeight(floor, state.dimensions);
            const joistHeight = getJoistHeightAboveFloor(floor.level, state.floors, state.roof, nextConfig);
            return {
              ...floor,
              walls: floor.walls.map((wall) => ({
                ...wall,
                subObjects: wall.subObjects.map((obj) =>
                  clampOuterWallSubObject(obj, wall, floor.level, totalFloors, state.dimensions, state.roof, floorH, joistHeight)
                ),
              })),
              internalWalls: (floor.internalWalls || []).map((wall) => ({
                ...wall,
                subObjects: wall.subObjects.map((obj) =>
                  clampInternalWallSubObject(obj, wall, floor.level, totalFloors, state.dimensions, state.roof, outerT, floorH, joistHeight)
                ),
              })),
            };
          }),
        };
      }),

      loadProject: (project) => set((state) => {
        if (!project || !project.dimensions || !project.floors) return {};
        const resolvedDims = { ...INITIAL_PROJECT_STATE.dimensions, ...project.dimensions };
        const resolvedWallLayers = project.wallLayers || INITIAL_PROJECT_STATE.wallLayers;
        const normalizedOuterThickness = getOuterWallThickness(resolvedWallLayers);
        const normalizedFloors = project.floors.map((floor) => {
          const syncedWalls = floor.walls.map((w) => ({ ...w, thickness: normalizedOuterThickness }));
          return {
            ...floor,
            walls: recalculateWallCoordinates(resolvedDims.width, resolvedDims.depth, syncedWalls),
          };
        });
        return {
          buildingType: project.buildingType || state.buildingType,
          dimensions: resolvedDims,
          roof: {
            ...INITIAL_PROJECT_STATE.roof,
            ...(project.roof || {}),
            roofOpening: project.roof?.roofOpening,
          },
          foundation: project.foundation || INITIAL_PROJECT_STATE.foundation,
          wallLayers: resolvedWallLayers,
          wallPreset: project.wallPreset || INITIAL_PROJECT_STATE.wallPreset,
          structuralConfig: {
            ...INITIAL_PROJECT_STATE.structuralConfig,
            ...(project.structuralConfig || {}),
          },
          topCover: project.topCover
            ? { ...INITIAL_PROJECT_STATE.topCover, ...project.topCover }
            : INITIAL_PROJECT_STATE.topCover,
          wallCovers: project.wallCovers
            ? {
                external: { ...INITIAL_PROJECT_STATE.wallCovers.external, ...project.wallCovers.external },
                internal: { ...INITIAL_PROJECT_STATE.wallCovers.internal, ...project.wallCovers.internal },
              }
            : INITIAL_PROJECT_STATE.wallCovers,
          roofCovers: project.roofCovers
            ? { ...DEFAULT_ROOF_COVERS, ...project.roofCovers }
            : DEFAULT_ROOF_COVERS,
          insulation: project.insulation
            ? { ...DEFAULT_INSULATION_CONFIG, ...project.insulation }
            : DEFAULT_INSULATION_CONFIG,
          floors: normalizedFloors,
          uiState: { ...state.uiState, selectedId: null, selectedType: null },
        };
      }),

      resetProject: () => set(() => ({
        ...INITIAL_PROJECT_STATE,
        floors: [
          {
            id: 'floor-0',
            level: 0,
            walls: createOuterWalls(4.0, 3.0, 0.15, 0),
            internalWalls: [],
          }
        ]
      }))
    }),
    {
      name: 'woodii-project-storage',
      partialize: (state) => ({
        buildingType: state.buildingType,
        dimensions: state.dimensions,
        roof: state.roof,
        foundation: state.foundation,
        wallLayers: state.wallLayers,
        wallPreset: state.wallPreset,
        structuralConfig: state.structuralConfig,
        topCover: state.topCover,
        wallCovers: state.wallCovers,
        roofCovers: state.roofCovers,
        insulation: state.insulation,
        floors: state.floors,
      }),
    }
  )
);

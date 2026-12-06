import { BuildingType, Floor, RoofConfig, RoofCoversConfig, StructuralConfig } from '../types';
import { DEFAULT_ROOF_COVERS } from './wallGeometry';

export interface DemoProject {
  buildingType: BuildingType;
  dimensions: {
    width: number;
    depth: number;
    heightPerFloor: number;
  };
  wallPreset: 'custom' | 'diffusion_open' | 'diffusion_closed';
  wallLayers: {
    outer: number;
    middle: number;
    inner: number;
  };
  structuralConfig: StructuralConfig;
  foundation: {
    type: 'slab' | 'screws';
  };
  roof: RoofConfig;
  roofCovers?: RoofCoversConfig;
  floors: Floor[];
}

export const DEMO_PROJECTS: { [key: string]: { name: string; project: DemoProject } } = {
  garden_shed: {
    name: "Classic Garden Shed (4.5×3.5m, Single Floor)",
    project: {
      buildingType: 'garden_saddle',
      dimensions: { width: 4.5, depth: 3.5, heightPerFloor: 2.4 },
      wallPreset: 'diffusion_closed',
      wallLayers: { outer: 0.02, middle: 0.07, inner: 0.00 },
      structuralConfig: { wallBlocking: true, floorBlocking: false },
      foundation: { type: 'slab' },
      roof: {
        type: 'saddle',
        inclination: 25,
        overhang: 0.35,
        gableOverhang: 0.25,
        hasRoofFloor: true,
        saddleStyle: 'collar_tie',
        thickness: 0.12,
        constructionWidth: 0.10,
      },
      floors: [
        {
          id: 'floor-0',
          level: 0,
          walls: [
            {
              id: 'wall-front',
              start: [-2.295, 1.75],
              end: [2.295, 1.75],
              thickness: 0.09,
              subObjects: [
                { id: 'door-main-0', type: 'door', position: 2.25, width: 0.9, height: 2.0, color: '#8B4513' }
              ]
            },
            {
              id: 'wall-right',
              start: [2.25, 1.705],
              end: [2.25, -1.705],
              thickness: 0.09,
              subObjects: [
                { id: 'window-side-0', type: 'window', position: 1.75, width: 1.0, height: 1.0, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-back',
              start: [2.295, -1.75],
              end: [-2.295, -1.75],
              thickness: 0.09,
              subObjects: []
            },
            {
              id: 'wall-left',
              start: [-2.25, -1.705],
              end: [-2.25, 1.705],
              thickness: 0.09,
              subObjects: []
            }
          ],
          internalWalls: [
            {
              id: 'internal-floor-0-demo-1',
              start: [-0.5, -1.705],
              end: [-0.5, 1.705],
              timberSize: { thickness: 0.04, width: 0.07 },
              liningThickness: 0.0125,
              subObjects: [
                { id: 'door-internal-1', type: 'door', position: 1.5, width: 0.8, height: 1.9, color: '#d2b48c' }
              ]
            }
          ]
        }
      ]
    }
  },

  cabin_5x35_flat: {
    name: "Studio Cabin 5×3.5m (Flat Roof, No Top Floor)",
    project: {
      buildingType: 'garden_flat',
      dimensions: { width: 5.0, depth: 3.5, heightPerFloor: 2.5 },
      wallPreset: 'diffusion_open',
      wallLayers: { outer: 0.02, middle: 0.10, inner: 0.02 },
      structuralConfig: { wallBlocking: true, floorBlocking: true },
      foundation: { type: 'screws' },
      roof: {
        type: 'flat',
        inclination: 8,
        overhang: 0.35,
        gableOverhang: 0.25,
        flatStyle: 'empty',
        hasRoofFloor: false,
        thickness: 0.15,
        constructionWidth: 0.12,
      },
      roofCovers: {
        ...DEFAULT_ROOF_COVERS,
        flashingMaterial: 'steel',
        gutterMaterial: 'steel',
      },
      floors: [
        {
          id: 'floor-0',
          level: 0,
          walls: [
            {
              id: 'wall-front',
              start: [-2.57, 1.75],
              end: [2.57, 1.75],
              thickness: 0.14,
              subObjects: [
                { id: 'door-cabin-flat-0', type: 'door', position: 1.15, width: 0.9, height: 2.0, color: '#3e2723' },
                { id: 'window-cabin-flat-front', type: 'window', position: 3.25, width: 1.8, height: 1.3, elevation: 0.8, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-right',
              start: [2.5, 1.68],
              end: [2.5, -1.68],
              thickness: 0.14,
              subObjects: [
                { id: 'window-cabin-flat-right', type: 'window', position: 1.68, width: 1.2, height: 1.15, elevation: 0.85, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-back',
              start: [2.57, -1.75],
              end: [-2.57, -1.75],
              thickness: 0.14,
              subObjects: [
                { id: 'window-cabin-flat-back', type: 'window', position: 2.57, width: 1.4, height: 1.0, elevation: 1.0, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-left',
              start: [-2.5, -1.68],
              end: [-2.5, 1.68],
              thickness: 0.14,
              subObjects: [
                { id: 'window-cabin-flat-left', type: 'window', position: 1.68, width: 1.2, height: 1.2, elevation: 0.85, color: '#ffffff' }
              ]
            }
          ],
          internalWalls: []
        }
      ]
    }
  },

  cabin_5x35_saddle: {
    name: "Garden Cabin 5×3.5m (Saddle Roof & Top Floor)",
    project: {
      buildingType: 'garden_saddle',
      dimensions: { width: 5.0, depth: 3.5, heightPerFloor: 2.5 },
      wallPreset: 'diffusion_open',
      wallLayers: { outer: 0.02, middle: 0.10, inner: 0.02 },
      structuralConfig: { wallBlocking: true, floorBlocking: true },
      foundation: { type: 'screws' },
      roof: {
        type: 'saddle',
        inclination: 38,
        overhang: 0.35,
        gableOverhang: 0.30,
        saddleStyle: 'sturdy_attic',
        atticWidthRatio: 0.55,
        collarTieHeight: 1.75,
        hasRoofFloor: true,
        roofFloorJoistHeight: 0.16,
        thickness: 0.15,
        constructionWidth: 0.12,
        roofOpening: { x: 1.45, z: -0.65, width: 0.9, depth: 1.2 },
      },
      roofCovers: {
        ...DEFAULT_ROOF_COVERS,
        flashingMaterial: 'steel',
        gutterMaterial: 'steel',
      },
      floors: [
        {
          id: 'floor-0',
          level: 0,
          walls: [
            {
              id: 'wall-front',
              start: [-2.57, 1.75],
              end: [2.57, 1.75],
              thickness: 0.14,
              subObjects: [
                { id: 'door-cabin-saddle-0', type: 'door', position: 1.15, width: 0.9, height: 2.0, color: '#3e2723' },
                { id: 'window-cabin-saddle-front', type: 'window', position: 3.25, width: 1.6, height: 1.2, elevation: 0.85, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-right',
              start: [2.5, 1.68],
              end: [2.5, -1.68],
              thickness: 0.14,
              subObjects: [
                { id: 'window-cabin-saddle-right', type: 'window', position: 1.68, width: 1.2, height: 1.1, elevation: 0.9, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-back',
              start: [2.57, -1.75],
              end: [-2.57, -1.75],
              thickness: 0.14,
              subObjects: [
                { id: 'window-cabin-saddle-back', type: 'window', position: 2.57, width: 1.4, height: 1.0, elevation: 1.0, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-left',
              start: [-2.5, -1.68],
              end: [-2.5, 1.68],
              thickness: 0.14,
              subObjects: [
                { id: 'window-cabin-saddle-left', type: 'window', position: 1.68, width: 1.1, height: 1.1, elevation: 0.9, color: '#ffffff' }
              ]
            }
          ],
          internalWalls: []
        }
      ]
    }
  },

  cabin_35x5_flat: {
    name: "Studio Cabin 3.5×5m (Flat Roof 90°, No Top Floor)",
    project: {
      buildingType: 'garden_flat',
      dimensions: { width: 3.5, depth: 5.0, heightPerFloor: 2.5 },
      wallPreset: 'diffusion_open',
      wallLayers: { outer: 0.02, middle: 0.10, inner: 0.02 },
      structuralConfig: { wallBlocking: true, floorBlocking: true },
      foundation: { type: 'screws' },
      roof: {
        type: 'flat',
        inclination: 10,
        overhang: 0.35,
        gableOverhang: 0.25,
        flatStyle: 'empty',
        hasRoofFloor: false,
        thickness: 0.15,
        constructionWidth: 0.12,
      },
      roofCovers: {
        ...DEFAULT_ROOF_COVERS,
        flashingMaterial: 'steel',
        gutterMaterial: 'steel',
      },
      floors: [
        {
          id: 'floor-0',
          level: 0,
          walls: [
            {
              id: 'wall-front',
              start: [-1.82, 2.5],
              end: [1.82, 2.5],
              thickness: 0.14,
              subObjects: [
                { id: 'window-cabin-35x5-flat-front', type: 'window', position: 1.82, width: 1.3, height: 1.2, elevation: 0.85, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-right',
              start: [1.75, 2.43],
              end: [1.75, -2.43],
              thickness: 0.14,
              subObjects: [
                { id: 'window-cabin-35x5-flat-right', type: 'window', position: 2.43, width: 1.5, height: 1.0, elevation: 1.0, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-back',
              start: [1.82, -2.5],
              end: [-1.82, -2.5],
              thickness: 0.14,
              subObjects: [
                { id: 'window-cabin-35x5-flat-back', type: 'window', position: 1.82, width: 1.3, height: 1.2, elevation: 0.85, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-left',
              start: [-1.75, -2.43],
              end: [-1.75, 2.43],
              thickness: 0.14,
              subObjects: [
                { id: 'door-cabin-35x5-flat-0', type: 'door', position: 1.2, width: 0.9, height: 2.0, color: '#3e2723' },
                { id: 'window-cabin-35x5-flat-left', type: 'window', position: 3.15, width: 1.8, height: 1.35, elevation: 0.8, color: '#ffffff' }
              ]
            }
          ],
          internalWalls: []
        }
      ]
    }
  },

  cabin_35x5_saddle: {
    name: "Garden Cabin 3.5×5m (Saddle Roof 90° & Top Floor)",
    project: {
      buildingType: 'garden_saddle',
      dimensions: { width: 3.5, depth: 5.0, heightPerFloor: 2.5 },
      wallPreset: 'diffusion_open',
      wallLayers: { outer: 0.02, middle: 0.10, inner: 0.02 },
      structuralConfig: { wallBlocking: true, floorBlocking: true },
      foundation: { type: 'screws' },
      roof: {
        type: 'saddle',
        inclination: 45,
        overhang: 0.35,
        gableOverhang: 0.30,
        saddleStyle: 'sturdy_attic',
        atticWidthRatio: 0.5,
        collarTieHeight: 1.45,
        hasRoofFloor: true,
        roofFloorJoistHeight: 0.16,
        thickness: 0.15,
        constructionWidth: 0.12,
        roofOpening: { x: 0.0, z: -1.35, width: 0.9, depth: 1.2 },
      },
      roofCovers: {
        ...DEFAULT_ROOF_COVERS,
        flashingMaterial: 'steel',
        gutterMaterial: 'steel',
      },
      floors: [
        {
          id: 'floor-0',
          level: 0,
          walls: [
            {
              id: 'wall-front',
              start: [-1.82, 2.5],
              end: [1.82, 2.5],
              thickness: 0.14,
              subObjects: [
                { id: 'window-cabin-35x5-saddle-front', type: 'window', position: 1.82, width: 1.2, height: 1.15, elevation: 0.85, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-right',
              start: [1.75, 2.43],
              end: [1.75, -2.43],
              thickness: 0.14,
              subObjects: [
                { id: 'door-cabin-35x5-saddle-0', type: 'door', position: 1.2, width: 0.9, height: 2.0, color: '#3e2723' },
                { id: 'window-cabin-35x5-saddle-right', type: 'window', position: 3.15, width: 1.6, height: 1.2, elevation: 0.85, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-back',
              start: [1.82, -2.5],
              end: [-1.82, -2.5],
              thickness: 0.14,
              subObjects: [
                { id: 'window-cabin-35x5-saddle-back', type: 'window', position: 1.82, width: 1.2, height: 1.15, elevation: 0.85, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-left',
              start: [-1.75, -2.43],
              end: [-1.75, 2.43],
              thickness: 0.14,
              subObjects: [
                { id: 'window-cabin-35x5-saddle-left', type: 'window', position: 2.43, width: 1.4, height: 1.0, elevation: 1.0, color: '#ffffff' }
              ]
            }
          ],
          internalWalls: []
        }
      ]
    }
  },

  tiny_house: {
    name: "Tiny House (5×3m, 2m Sleeping Loft)",
    project: {
      buildingType: 'tiny_house',
      dimensions: { width: 5.0, depth: 3.0, heightPerFloor: 2.5 },
      wallPreset: 'diffusion_open',
      wallLayers: { outer: 0.02, middle: 0.10, inner: 0.02 },
      structuralConfig: { wallBlocking: true, floorBlocking: true },
      foundation: { type: 'screws' },
      roof: {
        type: 'flat',
        inclination: 6,
        overhang: 0.35,
        gableOverhang: 0.25,
        flatStyle: 'empty',
        hasRoofFloor: false,
        thickness: 0.15,
        constructionWidth: 0.12,
      },
      roofCovers: {
        ...DEFAULT_ROOF_COVERS,
        flashingMaterial: 'steel',
        gutterMaterial: 'steel',
      },
      floors: [
        {
          id: 'floor-0',
          level: 0,
          height: 2.5,
          walls: [
            {
              id: 'wall-front',
              start: [-2.57, 1.5],
              end: [2.57, 1.5],
              thickness: 0.14,
              subObjects: [
                { id: 'door-main-0', type: 'door', position: 1.15, width: 0.9, height: 2.0, color: '#3e2723' },
                { id: 'window-front-0a', type: 'window', position: 2.75, width: 1.2, height: 1.15, elevation: 0.85, color: '#ffffff' },
                { id: 'window-front-0b', type: 'window', position: 4.25, width: 0.9, height: 1.15, elevation: 0.85, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-right',
              start: [2.5, 1.43],
              end: [2.5, -1.43],
              thickness: 0.14,
              subObjects: [
                { id: 'window-right-0', type: 'window', position: 1.43, width: 1.2, height: 1.15, elevation: 0.85, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-back',
              start: [2.57, -1.5],
              end: [-2.57, -1.5],
              thickness: 0.14,
              subObjects: [
                { id: 'window-back-0a', type: 'window', position: 1.55, width: 1.2, height: 1.0, elevation: 0.95, color: '#ffffff' },
                { id: 'window-back-0b', type: 'window', position: 3.55, width: 1.2, height: 1.0, elevation: 0.95, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-left',
              start: [-2.5, -1.43],
              end: [-2.5, 1.43],
              thickness: 0.14,
              subObjects: [
                { id: 'window-left-0', type: 'window', position: 1.43, width: 0.9, height: 1.0, elevation: 1.0, color: '#ffffff' }
              ]
            }
          ],
          internalWalls: []
        },
        {
          id: 'floor-1',
          level: 1,
          height: 2.0,
          floorOpening: { x: 1.75, z: -0.25, width: 0.85, depth: 1.6 },
          walls: [
            {
              id: 'wall-front',
              start: [-2.57, 1.5],
              end: [2.57, 1.5],
              thickness: 0.14,
              subObjects: [
                { id: 'window-front-1a', type: 'window', position: 1.55, width: 1.2, height: 0.75, elevation: 0.85, color: '#ffffff' },
                { id: 'window-front-1b', type: 'window', position: 3.55, width: 1.2, height: 0.75, elevation: 0.85, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-right',
              start: [2.5, 1.43],
              end: [2.5, -1.43],
              thickness: 0.14,
              subObjects: [
                { id: 'window-right-1', type: 'window', position: 1.43, width: 1.1, height: 0.75, elevation: 0.85, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-back',
              start: [2.57, -1.5],
              end: [-2.57, -1.5],
              thickness: 0.14,
              subObjects: [
                { id: 'window-back-1a', type: 'window', position: 1.55, width: 1.1, height: 0.75, elevation: 0.85, color: '#ffffff' },
                { id: 'window-back-1b', type: 'window', position: 3.55, width: 1.1, height: 0.75, elevation: 0.85, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-left',
              start: [-2.5, -1.43],
              end: [-2.5, 1.43],
              thickness: 0.14,
              subObjects: [
                { id: 'window-left-1', type: 'window', position: 1.43, width: 1.1, height: 0.75, elevation: 0.85, color: '#ffffff' }
              ]
            }
          ],
          internalWalls: [
            {
              id: 'internal-floor-1-demo-2',
              start: [0.8, -1.43],
              end: [0.8, 1.43],
              timberSize: { thickness: 0.04, width: 0.07 },
              liningThickness: 0.0125,
              subObjects: [
                { id: 'door-internal-2', type: 'door', position: 1.43, width: 0.8, height: 1.75, color: '#d2b48c' }
              ]
            }
          ]
        }
      ]
    }
  },

  complete_house_6x6: {
    name: "Complete House 6×6m (2 Floors & Inner Rooms)",
    project: {
      buildingType: 'garden_saddle',
      dimensions: { width: 6.0, depth: 6.0, heightPerFloor: 2.6 },
      wallPreset: 'custom',
      wallLayers: { outer: 0.02, middle: 0.14, inner: 0.02 },
      structuralConfig: { wallBlocking: true, floorBlocking: true, floorJoistHeight: 0.18 },
      foundation: { type: 'slab' },
      roof: {
        type: 'saddle',
        inclination: 32,
        overhang: 0.45,
        gableOverhang: 0.35,
        saddleStyle: 'sturdy_attic',
        atticWidthRatio: 0.5,
        collarTieHeight: 1.5,
        hasRoofFloor: true,
        roofFloorJoistHeight: 0.18,
        thickness: 0.16,
        constructionWidth: 0.10,
      },
      roofCovers: {
        ...DEFAULT_ROOF_COVERS,
        flashingMaterial: 'steel',
        gutterMaterial: 'steel',
      },
      floors: [
        {
          id: 'floor-0',
          level: 0,
          height: 2.6,
          walls: [
            {
              id: 'wall-front',
              start: [-3.09, 3.0],
              end: [3.09, 3.0],
              thickness: 0.18,
              subObjects: [
                { id: 'door-house-main', type: 'door', position: 1.94, width: 1.0, height: 2.0, color: '#3e2723' },
                { id: 'window-house-front-0', type: 'window', position: 4.35, width: 1.6, height: 1.3, elevation: 0.8, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-right',
              start: [3.0, 2.91],
              end: [3.0, -2.91],
              thickness: 0.18,
              subObjects: [
                { id: 'window-house-right-0a', type: 'window', position: 1.5, width: 1.4, height: 1.25, elevation: 0.85, color: '#ffffff' },
                { id: 'window-house-right-0b', type: 'window', position: 4.3, width: 1.2, height: 1.1, elevation: 1.0, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-back',
              start: [3.09, -3.0],
              end: [-3.09, -3.0],
              thickness: 0.18,
              subObjects: [
                { id: 'window-house-back-0a', type: 'window', position: 1.75, width: 1.3, height: 1.1, elevation: 1.0, color: '#ffffff' },
                { id: 'window-house-back-0b', type: 'window', position: 4.65, width: 0.7, height: 0.8, elevation: 1.3, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-left',
              start: [-3.0, -2.91],
              end: [-3.0, 2.91],
              thickness: 0.18,
              subObjects: [
                { id: 'window-house-left-0a', type: 'window', position: 0.73, width: 0.75, height: 0.9, elevation: 1.2, color: '#ffffff' },
                { id: 'window-house-left-0b', type: 'window', position: 3.46, width: 0.9, height: 1.15, elevation: 0.95, color: '#ffffff' }
              ]
            }
          ],
          internalWalls: [
            {
              id: 'internal-floor-0-spine',
              start: [-0.35, -2.91],
              end: [-0.35, 2.91],
              timberSize: { thickness: 0.04, width: 0.09 },
              liningThickness: 0.0125,
              subObjects: [
                { id: 'door-house-living', type: 'door', position: 4.41, width: 0.9, height: 2.0, color: '#d2b48c' }
              ]
            },
            {
              id: 'internal-floor-0-bath',
              start: [-2.91, -1.45],
              end: [-0.35, -1.45],
              timberSize: { thickness: 0.04, width: 0.07 },
              liningThickness: 0.0125,
              subObjects: [
                { id: 'door-house-bath-0', type: 'door', position: 1.76, width: 0.8, height: 2.0, color: '#d2b48c' }
              ]
            }
          ]
        },
        {
          id: 'floor-1',
          level: 1,
          height: 2.5,
          floorOpening: { x: -2.25, z: 0.55, width: 1.0, depth: 2.3 },
          walls: [
            {
              id: 'wall-front',
              start: [-3.09, 3.0],
              end: [3.09, 3.0],
              thickness: 0.18,
              subObjects: [
                { id: 'window-house-front-1a', type: 'window', position: 1.75, width: 1.1, height: 1.15, elevation: 0.9, color: '#ffffff' },
                { id: 'window-house-front-1b', type: 'window', position: 4.5, width: 1.4, height: 1.15, elevation: 0.9, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-right',
              start: [3.0, 2.91],
              end: [3.0, -2.91],
              thickness: 0.18,
              subObjects: [
                { id: 'window-house-right-1a', type: 'window', position: 1.5, width: 1.2, height: 1.15, elevation: 0.9, color: '#ffffff' },
                { id: 'window-house-right-1b', type: 'window', position: 4.35, width: 1.2, height: 1.15, elevation: 0.9, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-back',
              start: [3.09, -3.0],
              end: [-3.09, -3.0],
              thickness: 0.18,
              subObjects: [
                { id: 'window-house-back-1a', type: 'window', position: 1.65, width: 1.2, height: 1.15, elevation: 0.9, color: '#ffffff' },
                { id: 'window-house-back-1b', type: 'window', position: 4.6, width: 0.8, height: 0.9, elevation: 1.15, color: '#ffffff' }
              ]
            },
            {
              id: 'wall-left',
              start: [-3.0, -2.91],
              end: [-3.0, 2.91],
              thickness: 0.18,
              subObjects: [
                { id: 'window-house-left-1', type: 'window', position: 3.46, width: 0.9, height: 1.15, elevation: 0.95, color: '#ffffff' }
              ]
            }
          ],
          internalWalls: [
            {
              id: 'internal-floor-1-spine',
              start: [-0.35, -2.91],
              end: [-0.35, 2.91],
              timberSize: { thickness: 0.04, width: 0.09 },
              liningThickness: 0.0125,
              subObjects: [
                { id: 'door-house-bed-2', type: 'door', position: 2.11, width: 0.85, height: 2.0, color: '#d2b48c' },
                { id: 'door-house-bed-1', type: 'door', position: 4.16, width: 0.85, height: 2.0, color: '#d2b48c' }
              ]
            },
            {
              id: 'internal-floor-1-bedrooms',
              start: [-0.35, 0.0],
              end: [2.91, 0.0],
              timberSize: { thickness: 0.04, width: 0.07 },
              liningThickness: 0.0125,
              subObjects: []
            },
            {
              id: 'internal-floor-1-bath',
              start: [-2.91, -1.45],
              end: [-0.35, -1.45],
              timberSize: { thickness: 0.04, width: 0.07 },
              liningThickness: 0.0125,
              subObjects: [
                { id: 'door-house-bath-1', type: 'door', position: 1.76, width: 0.8, height: 2.0, color: '#d2b48c' }
              ]
            }
          ]
        }
      ]
    }
  },

  playhouse: {
    name: "Kids Playhouse (2.4×2m, Ground Screws)",
    project: {
      buildingType: 'playhouse',
      dimensions: { width: 2.4, depth: 2.0, heightPerFloor: 1.8 },
      wallPreset: 'custom',
      wallLayers: { outer: 0.015, middle: 0.05, inner: 0.01 },
      structuralConfig: { wallBlocking: false, floorBlocking: false },
      foundation: { type: 'screws' },
      roof: {
        type: 'saddle',
        inclination: 35,
        overhang: 0.25,
        gableOverhang: 0.20,
        hasRoofFloor: false,
        saddleStyle: 'collar_tie',
        thickness: 0.08,
        constructionWidth: 0.08,
      },
      floors: [
        {
          id: 'floor-0',
          level: 0,
          walls: [
            {
              id: 'wall-front',
              start: [-1.2375, 1.0],
              end: [1.2375, 1.0],
              thickness: 0.075,
              subObjects: [
                { id: 'door-main-0', type: 'door', position: 1.2, width: 0.6, height: 1.4, color: '#ff5722' }
              ]
            },
            {
              id: 'wall-right',
              start: [1.2, 0.9625],
              end: [1.2, -0.9625],
              thickness: 0.075,
              subObjects: [
                { id: 'window-side-0', type: 'window', position: 1.0, width: 0.6, height: 0.6, elevation: 0.7, color: '#ffeb3b' }
              ]
            },
            {
              id: 'wall-back',
              start: [1.2375, -1.0],
              end: [-1.2375, -1.0],
              thickness: 0.075,
              subObjects: []
            },
            {
              id: 'wall-left',
              start: [-1.2, -0.9625],
              end: [-1.2, 0.9625],
              thickness: 0.075,
              subObjects: []
            }
          ],
          internalWalls: []
        }
      ]
    }
  }
};

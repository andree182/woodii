import { useMemo, useState } from 'react';
import { SideCoverConfig, SubObject, Wall } from '../../types';
import { useProjectStore } from '../../store';
import { FrontSide, Shape, Path, Plane, Vector3 } from 'three';
import { useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import {
  Rect2D,
  RoofHalfPlane,
  clampSubObjectVertical,
  clipRectToRoofPlanes,
  getFloorBaseElevation,
  getFloorHeight,
  getJoistHeightAboveFloor,
  getOuterWallHeightAt,
  getOuterWallHeightBounds,
  getOuterWallThickness,
  isRoofFloorEnabled,
  subtractOpeningsFromRect,
} from '../../utils/wallGeometry';
import { capturePointer, releasePointer, setControlsEnabled } from './interactionUtils';

interface WallLayerSpec {
  suffix: string;
  zOffset: number;
  depth: number;
  color: string;
  opacity: number;
  xStartOffset: number;
  xEndOffset: number;
}

export default function WallRenderer({ wall, level, floorId }: { wall: Wall; level: number; floorId: string }) {
  const [isHovered, setIsHovered] = useState(false);
  const { controls } = useThree();
  const dimensions = useProjectStore((state) => state.dimensions);
  const floors = useProjectStore((state) => state.floors);
  const roof = useProjectStore((state) => state.roof);
  const uiState = useProjectStore((state) => state.uiState);
  const wallLayers = useProjectStore((state) => state.wallLayers);
  const wallPreset = useProjectStore((state) => state.wallPreset);
  const wallCovers = useProjectStore((state) => state.wallCovers);
  const structuralConfig = useProjectStore((state) => state.structuralConfig);
  const showDimensionsOnDrag = structuralConfig?.showDimensionsOnDrag !== false;
  const selectObject = useProjectStore((state) => state.selectObject);
  const startDragging = useProjectStore((state) => state.startDragging);
  const stopDragging = useProjectStore((state) => state.stopDragging);
  const updateDragPosition = useProjectStore((state) => state.updateDragPosition);

  const totalFloors = floors.length;
  const currentFloor = floors.find((f) => f.id === floorId) ?? floors[level];
  const floorHeight = getFloorHeight(currentFloor, dimensions);
  const floorY = getFloorBaseElevation(floors, level, dimensions, structuralConfig);
  const joistHeight = getJoistHeightAboveFloor(level, floors, roof, structuralConfig);

  const startX = wall.start[0];
  const startZ = wall.start[1];
  const endX = wall.end[0];
  const endZ = wall.end[1];

  const dx = endX - startX;
  const dz = endZ - startZ;
  const length = Math.sqrt(dx * dx + dz * dz);
  const rotationY = length >= 0.05 ? -Math.atan2(dz, dx) : 0;

  const wallId = `${floorId}-${wall.id}`;
  const isTopFloor = level === totalFloors - 1;
  const hasRoofFloor = isRoofFloorEnabled(roof);
  const outerWallThickness = getOuterWallThickness(wallLayers);
  const bounds = getOuterWallHeightBounds(wall, level, totalFloors, dimensions, roof, floorHeight, joistHeight, outerWallThickness);
  const customHeight = bounds.wallBaseHeight;
  const maxSurfaceHeight = Math.max(
    bounds.wallBaseHeight,
    bounds.hLeft,
    bounds.hRight,
    bounds.hPeak ?? 0
  );
  const mode = uiState.seeThroughMode;

  const { solidLayers, solidLayerExtrudeArgs, sheathingPanelsByLayer } = useMemo(() => {
    const { outer, middle, inner } = wallLayers;
    const T = outer + middle + inner;
    const isSideWall = wall.id === 'wall-left' || wall.id === 'wall-right';

    const layerSpecs: WallLayerSpec[] = [
      {
        suffix: 'outer',
        zOffset: T / 2 - outer,
        depth: outer,
        color: wallPreset === 'diffusion_closed' ? '#5c3a21' : '#8b5a2b',
        opacity: mode === 'seeThrough' ? 0.15 : 1.0,
        xStartOffset: isSideWall ? -T : outer,
        xEndOffset: isSideWall ? -T : outer,
      },
      {
        suffix: 'middle',
        zOffset: -T / 2 + inner,
        depth: wallPreset === 'diffusion_closed' ? 0 : middle,
        color: '#ded29e',
        opacity: mode === 'seeThrough' ? 0.25 : 1.0,
        xStartOffset: isSideWall ? -inner : outer,
        xEndOffset: isSideWall ? -inner : outer,
      },
      {
        suffix: 'inner',
        zOffset: -T / 2,
        depth: inner,
        color: wallPreset === 'diffusion_open' ? '#d2b48c' : '#e6e6e6',
        opacity: mode === 'seeThrough' ? 0.5 : 1.0,
        xStartOffset: isSideWall ? 0 : outer + middle,
        xEndOffset: isSideWall ? 0 : outer + middle,
      },
    ];

    const solidArgs = new Map<string, [Shape, { depth: number; bevelEnabled: false }]>();
    const sheathingMap = new Map<
      string,
      { key: string; zOffset: number; extrudeArgs: [Shape, { depth: number; bevelEnabled: false }] }[]
    >();

    if (length < 0.05 || mode === 'studsOnly') {
      return { solidLayers: layerSpecs, solidLayerExtrudeArgs: solidArgs, sheathingPanelsByLayer: sheathingMap };
    }

    const getSurfaceHeightAt = (x: number, isOuterCladding = false): number => {
      if (!isTopFloor) {
        return (floorHeight - joistHeight) + (isOuterCladding ? joistHeight : 0);
      }
      if (hasRoofFloor) {
        if (roof.type === 'saddle' || wall.id === 'wall-right') {
          return (floorHeight - joistHeight) + (isOuterCladding ? joistHeight : 0);
        }
        if (bounds.isSloped && length > 0) {
          return bounds.hLeft + (x / length) * (bounds.hRight - bounds.hLeft);
        }
        return bounds.wallBaseHeight;
      }
      if (bounds.isGablePeaked && bounds.hPeak !== undefined && length > 0) {
        const halfLen = length / 2;
        const t = Math.min(1, Math.abs(x - halfLen) / (halfLen || 1));
        return bounds.hPeak + t * (bounds.hLeft - bounds.hPeak);
      }
      if (bounds.isSloped && length > 0) {
        return bounds.hLeft + (x / length) * (bounds.hRight - bounds.hLeft);
      }
      return bounds.wallBaseHeight;
    };

    const localHeightAt = (x: number) =>
      getOuterWallHeightAt(wall, x, length, level, totalFloors, dimensions, roof, floorHeight, joistHeight);

    const getSurfaceRoofPlanes = (isOuterCladding = false): RoofHalfPlane[] => {
      if (!isTopFloor) {
        return [{ slope: 0, intercept: (floorHeight - joistHeight) + (isOuterCladding ? joistHeight : 0) }];
      }
      if (hasRoofFloor) {
        if (roof.type === 'saddle' || wall.id === 'wall-right') {
          return [{ slope: 0, intercept: (floorHeight - joistHeight) + (isOuterCladding ? joistHeight : 0) }];
        }
        if (bounds.isSloped && length > 0) {
          return [{ slope: (bounds.hRight - bounds.hLeft) / length, intercept: bounds.hLeft }];
        }
        return [{ slope: 0, intercept: bounds.wallBaseHeight }];
      }
      if (bounds.isGablePeaked && bounds.hPeak !== undefined && length > 0) {
        const halfLen = length / 2;
        const m = (bounds.hPeak - bounds.hLeft) / halfLen;
        return [
          { slope: m, intercept: bounds.hLeft },
          { slope: -m, intercept: bounds.hPeak + m * halfLen },
        ];
      }
      if (bounds.isSloped && length > 0) {
        return [{ slope: (bounds.hRight - bounds.hLeft) / length, intercept: bounds.hLeft }];
      }
      return [{ slope: 0, intercept: bounds.wallBaseHeight }];
    };

    const openingRects: Rect2D[] = wall.subObjects.map((obj) => {
      const defaultElevation = obj.type === 'window' ? 0.9 : 0;
      const currentElevation = obj.elevation !== undefined ? obj.elevation : defaultElevation;
      const localWallHeightAtObj = localHeightAt(obj.position);
      const clampedElevation = Math.max(0, Math.min(Math.max(0, localWallHeightAtObj - obj.height), currentElevation));
      return {
        xStart: obj.position - obj.width / 2,
        xEnd: obj.position + obj.width / 2,
        yStart: clampedElevation,
        yEnd: clampedElevation + obj.height,
      };
    });

    if (mode === 'sheathing') {
      const buildSheathing = (layer: WallLayerSpec, config: SideCoverConfig) => {
        const list: { key: string; zOffset: number; extrudeArgs: [Shape, { depth: number; bevelEnabled: false }] }[] = [];
        const isPanel = config.material.startsWith('osb') || config.material === 'plasterboard';
        const sheetW = config.length;
        const sheetH = config.width;
        const gap = isPanel ? 0.003 : (config.gap || 0.01);

        const isOuterCladding = layer.suffix === 'outer';
        const extraCladding = isOuterCladding && (!isTopFloor || hasRoofFloor) ? joistHeight : 0;
        const maxH = maxSurfaceHeight + extraCladding;
        const numRows = Math.ceil(maxH / (sheetH + gap));
        const planes = getSurfaceRoofPlanes(isOuterCladding);
        const extrudeOpts: { depth: number; bevelEnabled: false } = { depth: layer.depth, bevelEnabled: false };

        const xMin = layer.xStartOffset;
        const xMax = length - layer.xEndOffset;
        const zNudge = layer.suffix === 'outer' ? 0.0015 : -0.0015;

        for (let r = 0; r < numRows; r++) {
          const py = r * (sheetH + gap);
          if (py >= maxH - 0.01) break;
          const ph = Math.min(sheetH, maxH - py);
          const xOffset = isPanel ? (r % 2) * (sheetW / 2) : 0;
          let px = xMin - xOffset;
          let panelIdx = 0;

          while (px < xMax) {
            const xStart = Math.max(xMin, px);
            const xEnd = Math.min(xMax, px + sheetW);

            if (xEnd - xStart > 0.02) {
              const subRects = subtractOpeningsFromRect(
                { xStart, xEnd, yStart: py, yEnd: py + ph },
                openingRects
              );
              subRects.forEach((rect, subIdx) => {
                const poly = clipRectToRoofPlanes(rect.xStart, rect.xEnd, rect.yStart, rect.yEnd, planes);
                if (!poly) return;
                const shape = new Shape();
                shape.moveTo(poly[0][0], poly[0][1]);
                for (let i = 1; i < poly.length; i++) {
                  shape.lineTo(poly[i][0], poly[i][1]);
                }
                shape.closePath();
                list.push({
                  key: `${wallId}-${layer.suffix}-${r}-${panelIdx}-${subIdx}`,
                  zOffset: layer.zOffset + zNudge,
                  extrudeArgs: [shape, extrudeOpts],
                });
              });
            }
            px += sheetW + gap;
            panelIdx++;
          }
        }
        return list;
      };

      for (const layer of layerSpecs) {
        if (layer.depth <= 0.001) continue;
        if (layer.suffix === 'outer' && wallCovers.external.material !== 'none') {
          sheathingMap.set('outer', buildSheathing(layer, wallCovers.external));
        } else if (layer.suffix === 'inner' && wallCovers.internal.material !== 'none') {
          sheathingMap.set('inner', buildSheathing(layer, wallCovers.internal));
        }
      }
    } else {
      for (const layer of layerSpecs) {
        if (layer.depth <= 0.001) continue;
        const isOuterCladding = layer.suffix === 'outer';
        const shape = new Shape();
        const xRight = length - layer.xEndOffset;
        shape.moveTo(layer.xStartOffset, 0);
        shape.lineTo(xRight, 0);
        shape.lineTo(xRight, getSurfaceHeightAt(xRight, isOuterCladding));
        if (!hasRoofFloor && bounds.isGablePeaked && layer.xStartOffset < length / 2 && xRight > length / 2) {
          shape.lineTo(length / 2, getSurfaceHeightAt(length / 2, isOuterCladding));
        }
        shape.lineTo(layer.xStartOffset, getSurfaceHeightAt(layer.xStartOffset, isOuterCladding));
        shape.closePath();

        for (const rect of openingRects) {
          if (rect.xEnd > layer.xStartOffset && rect.xStart < length - layer.xEndOffset) {
            const holePath = new Path();
            const xStart = Math.max(layer.xStartOffset, rect.xStart);
            const xEnd = Math.min(length - layer.xEndOffset, rect.xEnd);
            holePath.moveTo(xStart, rect.yStart);
            holePath.lineTo(xStart, rect.yEnd);
            holePath.lineTo(xEnd, rect.yEnd);
            holePath.lineTo(xEnd, rect.yStart);
            holePath.closePath();
            shape.holes.push(holePath);
          }
        }

        solidArgs.set(layer.suffix, [shape, { depth: layer.depth, bevelEnabled: false }]);
      }
    }

    return { solidLayers: layerSpecs, solidLayerExtrudeArgs: solidArgs, sheathingPanelsByLayer: sheathingMap };
  }, [
    wall,
    wallId,
    length,
    level,
    totalFloors,
    dimensions,
    roof,
    floorHeight,
    joistHeight,
    hasRoofFloor,
    isTopFloor,
    bounds.hLeft,
    bounds.hRight,
    bounds.hPeak,
    bounds.isGablePeaked,
    bounds.isSloped,
    bounds.wallBaseHeight,
    maxSurfaceHeight,
    wallLayers,
    wallPreset,
    wallCovers,
    mode,
  ]);

  if (length < 0.05) return null;

  const getLocalWallHeightAt = (x: number) =>
    getOuterWallHeightAt(wall, x, length, level, totalFloors, dimensions, roof, floorHeight, joistHeight);

  const wallCenterX = (startX + endX) / 2;
  const wallCenterZ = (startZ + endZ) / 2;

  return (
    <group position={[startX, floorY, startZ]} rotation={[0, rotationY, 0]}>
      {mode !== 'studsOnly' && (() => {
        const isSelected = uiState.selectedId === wallId;

        const getCoverColor = (config: SideCoverConfig) =>
          isSelected
            ? '#ff8c00'
            : config.material === 'plasterboard'
              ? '#eeeeee'
              : config.material.startsWith('osb')
                ? '#bfa37a'
                : '#8b5a2b';

        return (
          <group>
            {solidLayers.filter((layer) => layer.depth > 0.001).map((layer) => {
              if (mode === 'sheathing') {
                const config = layer.suffix === 'outer' ? wallCovers.external : layer.suffix === 'inner' ? wallCovers.internal : null;
                const panels = sheathingPanelsByLayer.get(layer.suffix);
                if (!config || !panels) return null;
                const layerColor = getCoverColor(config);
                return (
                  <group key={layer.suffix}>
                    {panels.map((p) => (
                      <mesh
                        key={p.key}
                        position={[0, 0, p.zOffset]}
                        castShadow
                        receiveShadow
                        onClick={(e) => {
                          e.stopPropagation();
                          selectObject(wallId, 'wall');
                        }}
                      >
                        <extrudeGeometry args={p.extrudeArgs} />
                        <meshStandardMaterial
                          color={layerColor}
                          roughness={0.7}
                          transparent={false}
                          opacity={1.0}
                          depthWrite={true}
                        />
                      </mesh>
                    ))}
                  </group>
                );
              }

              const extrudeArgs = solidLayerExtrudeArgs.get(layer.suffix);
              if (!extrudeArgs) return null;

              const layerColor = isSelected ? '#ff8c00' : layer.color;
              const baseOpacity = isSelected ? Math.min(1.0, layer.opacity + 0.15) : layer.opacity;
              const isTransparent = mode === 'seeThrough';
              const layerOpacity = isTransparent && isHovered ? baseOpacity * 0.25 : baseOpacity;

              return (
                <mesh
                  key={`${wallId}-${layer.suffix}`}
                  position={[0, 0, layer.zOffset]}
                  castShadow
                  receiveShadow
                  onClick={(e) => {
                    e.stopPropagation();
                    selectObject(wallId, 'wall');
                  }}
                  onPointerOver={(e) => {
                    e.stopPropagation();
                    setIsHovered(true);
                  }}
                  onPointerOut={() => {
                    setIsHovered(false);
                  }}
                >
                  <extrudeGeometry args={extrudeArgs} />
                  <meshStandardMaterial
                    key={isTransparent ? 'transparent' : 'opaque'}
                    color={layerColor}
                    roughness={0.7}
                    transparent={isTransparent}
                    opacity={layerOpacity}
                    depthWrite={!isTransparent}
                    side={FrontSide}
                  />
                </mesh>
              );
            })}
          </group>
        );
      })()}

      {uiState.selectedId === wallId && (
        <mesh
          position={[length / 2, customHeight / 2, wall.thickness / 2 + 0.2]}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => {
            e.stopPropagation();
            setControlsEnabled(controls, false);
            startDragging(wallId, 'wallHandle');
            capturePointer(e);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            setControlsEnabled(controls, true);
            stopDragging();
            releasePointer(e);
          }}
          onPointerMove={(e) => {
            if (uiState.isDragging && uiState.draggedId === wallId) {
              e.stopPropagation();
              const floorPlane = new Plane(new Vector3(0, 1, 0), -(floorY + customHeight / 2));
              const intersection = new Vector3();
              if (e.ray.intersectPlane(floorPlane, intersection)) {
                updateDragPosition([intersection.x, intersection.y, intersection.z]);
              }
            }
          }}
          onPointerOver={(e) => {
            e.stopPropagation();
            document.body.style.cursor = 'ew-resize';
          }}
          onPointerOut={(e) => {
            e.stopPropagation();
            document.body.style.cursor = 'default';
          }}
        >
          <sphereGeometry args={[0.12, 16, 16]} />
          <meshStandardMaterial color="#ff8c00" emissive="#ff8c00" emissiveIntensity={0.5} roughness={0.3} />
        </mesh>
      )}

      {wall.subObjects.map((rawObj) => {
        const isDoor = rawObj.type === 'door';
        const isWindow = rawObj.type === 'window';
        const isOpening = rawObj.type === 'opening';

        const localWallHeightAtObj = getLocalWallHeightAt(rawObj.position);
        const { height: clampedHeight, elevation: clampedElevation } = clampSubObjectVertical(
          rawObj,
          localWallHeightAtObj,
          undefined,
          bounds.topPlateCount
        );

        const obj = { ...rawObj, height: clampedHeight, elevation: clampedElevation };
        const localY = obj.elevation + obj.height / 2;
        const objId = obj.id;

        return (
          <group key={objId} position={[obj.position, localY, 0]}>
            <mesh
              castShadow={false}
              receiveShadow={false}
              onClick={(e) => {
                e.stopPropagation();
                selectObject(objId, 'subObject');
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                selectObject(objId, 'subObject');
                setControlsEnabled(controls, false);
                startDragging(objId, 'subObject');
                capturePointer(e);
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                setControlsEnabled(controls, true);
                stopDragging();
                releasePointer(e);
              }}
              onPointerMove={(e) => {
                if (uiState.isDragging && uiState.draggedId === objId) {
                  e.stopPropagation();
                  const normal = new Vector3(-dz, 0, dx).normalize();
                  const wallPlane = new Plane().setFromNormalAndCoplanarPoint(
                    normal,
                    new Vector3(wallCenterX, 0, wallCenterZ)
                  );
                  const intersection = new Vector3();
                  if (e.ray.intersectPlane(wallPlane, intersection)) {
                    updateDragPosition([intersection.x, intersection.y, intersection.z]);
                  }
                }
              }}
              onPointerOver={(e) => {
                e.stopPropagation();
                document.body.style.cursor = 'move';
              }}
              onPointerOut={(e) => {
                e.stopPropagation();
                document.body.style.cursor = 'default';
              }}
            >
              <boxGeometry args={[obj.width, obj.height, wall.thickness + 0.04]} />
              <meshBasicMaterial transparent={true} opacity={0} depthWrite={false} />
            </mesh>

            {isOpening && (
              <group>
                <mesh position={[0, obj.height / 2 - 0.02, 0]}>
                  <boxGeometry args={[obj.width, 0.04, wall.thickness + 0.02]} />
                  <meshStandardMaterial color={uiState.selectedId === objId ? '#ff8c00' : '#444444'} roughness={0.7} />
                </mesh>
                <mesh position={[0, -obj.height / 2 + 0.02, 0]}>
                  <boxGeometry args={[obj.width, 0.04, wall.thickness + 0.02]} />
                  <meshStandardMaterial color={uiState.selectedId === objId ? '#ff8c00' : '#444444'} roughness={0.7} />
                </mesh>
                <mesh position={[-obj.width / 2 + 0.02, 0, 0]}>
                  <boxGeometry args={[0.04, obj.height - 0.08, wall.thickness + 0.02]} />
                  <meshStandardMaterial color={uiState.selectedId === objId ? '#ff8c00' : '#444444'} roughness={0.7} />
                </mesh>
                <mesh position={[obj.width / 2 - 0.02, 0, 0]}>
                  <boxGeometry args={[0.04, obj.height - 0.08, wall.thickness + 0.02]} />
                  <meshStandardMaterial color={uiState.selectedId === objId ? '#ff8c00' : '#444444'} roughness={0.7} />
                </mesh>
              </group>
            )}

            {isWindow && (
              <group>
                <mesh position={[0, obj.height / 2 - 0.04, 0]}>
                  <boxGeometry args={[obj.width, 0.08, wall.thickness + 0.02]} />
                  <meshStandardMaterial color={uiState.selectedId === objId ? '#ff8c00' : '#eeeeee'} roughness={0.5} />
                </mesh>
                <mesh position={[0, -obj.height / 2 + 0.04, 0]}>
                  <boxGeometry args={[obj.width, 0.08, wall.thickness + 0.02]} />
                  <meshStandardMaterial color={uiState.selectedId === objId ? '#ff8c00' : '#eeeeee'} roughness={0.5} />
                </mesh>
                <mesh position={[-obj.width / 2 + 0.04, 0, 0]}>
                  <boxGeometry args={[0.08, obj.height - 0.16, wall.thickness + 0.02]} />
                  <meshStandardMaterial color={uiState.selectedId === objId ? '#ff8c00' : '#eeeeee'} roughness={0.5} />
                </mesh>
                <mesh position={[obj.width / 2 - 0.04, 0, 0]}>
                  <boxGeometry args={[0.08, obj.height - 0.16, wall.thickness + 0.02]} />
                  <meshStandardMaterial color={uiState.selectedId === objId ? '#ff8c00' : '#eeeeee'} roughness={0.5} />
                </mesh>
                <mesh position={[0, 0, 0]}>
                  <boxGeometry args={[obj.width - 0.08, obj.height - 0.08, 0.02]} />
                  <meshStandardMaterial color="#a0d0f0" transparent opacity={0.4} roughness={0.1} metalness={0.9} />
                </mesh>
              </group>
            )}

            {isDoor && (
              <group>
                <mesh position={[0, obj.height / 2 - 0.02, 0]}>
                  <boxGeometry args={[obj.width, 0.04, wall.thickness + 0.02]} />
                  <meshStandardMaterial color={uiState.selectedId === objId ? '#ff8c00' : '#333333'} roughness={0.5} />
                </mesh>
                <mesh position={[-obj.width / 2 + 0.02, 0, 0]}>
                  <boxGeometry args={[0.04, obj.height - 0.04, wall.thickness + 0.02]} />
                  <meshStandardMaterial color={uiState.selectedId === objId ? '#ff8c00' : '#333333'} roughness={0.5} />
                </mesh>
                <mesh position={[obj.width / 2 - 0.02, 0, 0]}>
                  <boxGeometry args={[0.04, obj.height - 0.04, wall.thickness + 0.02]} />
                  <meshStandardMaterial color={uiState.selectedId === objId ? '#ff8c00' : '#333333'} roughness={0.5} />
                </mesh>
                <mesh position={[0, 0, 0]}>
                  <boxGeometry args={[obj.width - 0.04, obj.height - 0.04, 0.04]} />
                  <meshStandardMaterial color={uiState.selectedId === objId ? '#ff8c00' : (obj.color || '#8B4513')} roughness={0.8} />
                </mesh>
              </group>
            )}

            <OpeningDragGuides
              obj={obj}
              length={length}
              isDragging={uiState.isDragging && uiState.draggedId === objId}
              showDimensions={showDimensionsOnDrag}
            />
          </group>
        );
      })}
    </group>
  );
}

const labelStyle = {
  background: 'rgba(0, 0, 0, 0.85)',
  color: '#ff8c00',
  border: '1px solid #ff8c00',
  padding: '2px 6px',
  borderRadius: '4px',
  fontSize: '10px',
  fontWeight: 'bold' as const,
  whiteSpace: 'nowrap' as const,
  pointerEvents: 'none' as const,
  boxShadow: '0 2px 4px rgba(0,0,0,0.5)',
  fontFamily: 'monospace'
};

export function OpeningDragGuides({
  obj,
  length,
  isDragging,
  showDimensions
}: {
  obj: SubObject & { elevation: number };
  length: number;
  isDragging: boolean;
  showDimensions: boolean;
}) {
  if (!isDragging || !showDimensions) return null;

  const gapL = obj.position - obj.width / 2;
  const gapR = length - (obj.position + obj.width / 2);
  const hasElevation = obj.elevation > 0.05;

  return (
    <group>
      {gapL > 0.02 && (
        <group>
          <mesh position={[(-obj.position - obj.width / 2) / 2, 0, 0]}>
            <boxGeometry args={[gapL, 0.015, 0.015]} />
            <meshBasicMaterial color="#ff8c00" opacity={0.6} transparent />
          </mesh>
          <mesh position={[-obj.position, 0, 0]}>
            <boxGeometry args={[0.015, 0.1, 0.015]} />
            <meshBasicMaterial color="#ff8c00" opacity={0.8} transparent />
          </mesh>
          <mesh position={[-obj.width / 2, 0, 0]}>
            <boxGeometry args={[0.015, 0.1, 0.015]} />
            <meshBasicMaterial color="#ff8c00" opacity={0.8} transparent />
          </mesh>
          <Html position={[(-obj.position - obj.width / 2) / 2, 0.12, 0]} center>
            <div style={labelStyle}>
              {(gapL * 100).toFixed(0)} cm
            </div>
          </Html>
        </group>
      )}

      {gapR > 0.02 && (
        <group>
          <mesh position={[(obj.width / 2 + (length - obj.position)) / 2, 0, 0]}>
            <boxGeometry args={[gapR, 0.015, 0.015]} />
            <meshBasicMaterial color="#ff8c00" opacity={0.6} transparent />
          </mesh>
          <mesh position={[obj.width / 2, 0, 0]}>
            <boxGeometry args={[0.015, 0.1, 0.015]} />
            <meshBasicMaterial color="#ff8c00" opacity={0.8} transparent />
          </mesh>
          <mesh position={[length - obj.position, 0, 0]}>
            <boxGeometry args={[0.015, 0.1, 0.015]} />
            <meshBasicMaterial color="#ff8c00" opacity={0.8} transparent />
          </mesh>
          <Html position={[(obj.width / 2 + (length - obj.position)) / 2, 0.12, 0]} center>
            <div style={labelStyle}>
              {(gapR * 100).toFixed(0)} cm
            </div>
          </Html>
        </group>
      )}

      <Html position={[0, obj.height / 2 + 0.12, 0]} center>
        <div style={labelStyle}>
          W: {(obj.width * 100).toFixed(0)} cm
        </div>
      </Html>

      <Html position={[obj.width / 2 + 0.15, 0, 0]} center>
        <div style={labelStyle}>
          H: {(obj.height * 100).toFixed(0)} cm
        </div>
      </Html>

      {hasElevation && (
        <group>
          <mesh position={[-obj.width / 2 - 0.1, -obj.height / 2 - obj.elevation / 2, 0]}>
            <boxGeometry args={[0.015, obj.elevation, 0.015]} />
            <meshBasicMaterial color="#ff8c00" opacity={0.6} transparent />
          </mesh>
          <mesh position={[-obj.width / 2 - 0.1, -obj.height / 2 - obj.elevation, 0]}>
            <boxGeometry args={[0.1, 0.015, 0.015]} />
            <meshBasicMaterial color="#ff8c00" opacity={0.8} transparent />
          </mesh>
          <mesh position={[-obj.width / 2 - 0.1, -obj.height / 2, 0]}>
            <boxGeometry args={[0.1, 0.015, 0.015]} />
            <meshBasicMaterial color="#ff8c00" opacity={0.8} transparent />
          </mesh>
          <Html position={[-obj.width / 2 - 0.1, -obj.height / 2 - obj.elevation / 2, 0]} center>
            <div style={labelStyle}>
              Elev: {(obj.elevation * 100).toFixed(0)} cm
            </div>
          </Html>
        </group>
      )}
    </group>
  );
}

import { useState } from 'react';
import { InternalWall, SideCoverConfig } from '../../types';
import { useProjectStore } from '../../store';
import { DoubleSide, FrontSide, Shape, Path, Plane, Vector3 } from 'three';
import { useThree } from '@react-three/fiber';
import { getMaterialProps } from './materialProps';
import { OpeningDragGuides } from './WallRenderer';
import {
  RoofHalfPlane,
  clampSubObjectVertical,
  clipRectToRoofPlanes,
  getFloorBaseElevation,
  getFloorHeight,
  getFloorWallBaseHeight,
  getInternalWallThickness,
  getJoistHeightAboveFloor,
  getRoofUndersideLocalHeight,
  isRoofFloorEnabled,
} from '../../utils/wallGeometry';
import { capturePointer, releasePointer, setControlsEnabled } from './interactionUtils';

interface InternalLayerSpec {
  suffix: string;
  zOffset: number;
  depth: number;
  color: string;
  opacity: number;
}

export default function InternalWallRenderer({ wall, level }: { wall: InternalWall; level: number }) {
  const [isHovered, setIsHovered] = useState(false);
  const { controls } = useThree();
  const dimensions = useProjectStore((state) => state.dimensions);
  const floors = useProjectStore((state) => state.floors);
  const roof = useProjectStore((state) => state.roof);
  const uiState = useProjectStore((state) => state.uiState);
  const wallCovers = useProjectStore((state) => state.wallCovers);
  const structuralConfig = useProjectStore((state) => state.structuralConfig);
  const showDimensionsOnDrag = structuralConfig?.showDimensionsOnDrag !== false;
  const selectObject = useProjectStore((state) => state.selectObject);
  const startDragging = useProjectStore((state) => state.startDragging);
  const stopDragging = useProjectStore((state) => state.stopDragging);
  const updateDragPosition = useProjectStore((state) => state.updateDragPosition);

  const totalFloors = floors.length;
  const currentFloor = floors.find((f) => f.level === level) ?? floors[level];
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
  if (length < 0.05) return null;
  const rotationY = -Math.atan2(dz, dx);

  const wallId = wall.id;
  const isSelected = uiState.selectedId === wallId;

  const hasRoofFloor = isRoofFloorEnabled(roof);
  const isTopFloor = level === totalFloors - 1;
  const topPlateCount: 1 | 2 = isTopFloor && !hasRoofFloor ? 1 : 2;
  const wallBaseHeight = getFloorWallBaseHeight(level, totalFloors, floorHeight, hasRoofFloor, joistHeight);
  const outerWallThickness = floors[level]?.walls[0]?.thickness ?? 0.15;
  const ux = dx / length;

  const getWallHeightAt = (lx: number): number => {
    if (isTopFloor && !hasRoofFloor) {
      return getRoofUndersideLocalHeight(startX + lx * ux, dimensions, roof, outerWallThickness, floorHeight);
    }
    return wallBaseHeight;
  };

  const ridgePeakLx =
    isTopFloor && !hasRoofFloor && roof.type === 'saddle' && Math.abs(ux) > 1e-4
      ? -startX / ux
      : -1;
  const hasRidgePeak = ridgePeakLx > 0.02 && ridgePeakLx < length - 0.02;
  const maxWallHeight = Math.max(
    getWallHeightAt(0),
    getWallHeightAt(length),
    hasRidgePeak ? getWallHeightAt(ridgePeakLx) : 0
  );

  const createInternalWallShape = (xStartOffset: number, xEndOffset: number) => {
    const shape = new Shape();
    const xRight = length - xEndOffset;
    shape.moveTo(xStartOffset, 0);
    shape.lineTo(xRight, 0);
    shape.lineTo(xRight, getWallHeightAt(xRight));
    if (hasRidgePeak && xStartOffset < ridgePeakLx && xRight > ridgePeakLx) {
      shape.lineTo(ridgePeakLx, getWallHeightAt(ridgePeakLx));
    }
    shape.lineTo(xStartOffset, getWallHeightAt(xStartOffset));
    shape.closePath();

    wall.subObjects.forEach((obj) => {
      const localH = getWallHeightAt(obj.position);
      const { height: clampedH, elevation: clampedElevation } = clampSubObjectVertical(
        obj,
        localH,
        wall.timberSize.thickness,
        topPlateCount
      );

      const objLeft = obj.position - obj.width / 2;
      const objRight = obj.position + obj.width / 2;
      if (objRight > xStartOffset && objLeft < length - xEndOffset) {
        const holePath = new Path();
        const xStart = Math.max(xStartOffset, objLeft);
        const xEnd = Math.min(length - xEndOffset, objRight);
        const yStart = clampedElevation;
        const yEnd = clampedElevation + clampedH;

        holePath.moveTo(xStart, yStart);
        holePath.lineTo(xStart, yEnd);
        holePath.lineTo(xEnd, yEnd);
        holePath.lineTo(xEnd, yStart);
        holePath.closePath();

        shape.holes.push(holePath);
      }
    });

    return shape;
  };

  const getRoofPlanes = (): RoofHalfPlane[] => {
    if (!(isTopFloor && !hasRoofFloor)) {
      return [{ slope: 0, intercept: wallBaseHeight }];
    }
    const tanA = Math.tan((roof.inclination * Math.PI) / 180);
    const halfGableW = dimensions.width / 2 + outerWallThickness / 2;
    if (roof.type === 'flat') {
      return [{ slope: -ux * tanA, intercept: floorHeight + (halfGableW - startX) * tanA }];
    }
    return [
      { slope: -ux * tanA, intercept: floorHeight + (halfGableW - startX) * tanA },
      { slope: ux * tanA, intercept: floorHeight + (halfGableW + startX) * tanA },
    ];
  };

  const createPanelShape = (xStart: number, xEnd: number, yStart: number, yHeight: number) => {
    const poly = clipRectToRoofPlanes(xStart, xEnd, yStart, yStart + yHeight, getRoofPlanes());
    if (!poly) return null;

    const shape = new Shape();
    shape.moveTo(poly[0][0], poly[0][1]);
    for (let i = 1; i < poly.length; i++) {
      shape.lineTo(poly[i][0], poly[i][1]);
    }
    shape.closePath();

    wall.subObjects.forEach((obj) => {
      const localH = getWallHeightAt(obj.position);
      const { height: clampedH, elevation: clampedElevation } = clampSubObjectVertical(
        obj,
        localH,
        wall.timberSize.thickness,
        topPlateCount
      );

      const objLeft = obj.position - obj.width / 2;
      const objRight = obj.position + obj.width / 2;
      const objBottom = clampedElevation;
      const objTop = clampedElevation + clampedH;

      const intersectLeft = Math.max(xStart, objLeft);
      const intersectRight = Math.min(xEnd, objRight);
      const intersectBottom = Math.max(yStart, objBottom);
      const minRoofOverHole = Math.min(getWallHeightAt(intersectLeft), getWallHeightAt(intersectRight));
      const intersectTop = Math.min(yStart + yHeight, objTop, minRoofOverHole - 1e-3);

      if (intersectRight > intersectLeft && intersectTop > intersectBottom) {
        const holePath = new Path();
        holePath.moveTo(intersectLeft, intersectBottom);
        holePath.lineTo(intersectLeft, intersectTop);
        holePath.lineTo(intersectRight, intersectTop);
        holePath.lineTo(intersectRight, intersectBottom);
        holePath.closePath();
        shape.holes.push(holePath);
      }
    });

    return shape;
  };

  return (
    <group position={[startX, floorY, startZ]} rotation={[0, rotationY, 0]}>
      {uiState.seeThroughMode !== 'studsOnly' && (() => {
        const mode = uiState.seeThroughMode;
        const { width: timberWidth } = wall.timberSize;
        const lining = wall.liningThickness;

        const layers = [
          {
            suffix: 'left',
            zOffset: -timberWidth / 2 - lining,
            depth: lining,
            color: '#e6e6e6',
            opacity: mode === 'seeThrough' ? 0.5 : 1.0,
          },
          {
            suffix: 'right',
            zOffset: timberWidth / 2,
            depth: lining,
            color: '#e6e6e6',
            opacity: mode === 'seeThrough' ? 0.5 : 1.0,
          }
        ];

        const renderSheathingPanels = (layer: InternalLayerSpec, config: SideCoverConfig) => {
          const panels: React.ReactNode[] = [];
          const isPanel = config.material.startsWith('osb') || config.material === 'plasterboard';
          const sheetW = config.length; 
          const sheetH = config.width;   
          const gap = isPanel ? 0.003 : (config.gap || 0.01);

          const maxH = maxWallHeight;
          const numRows = Math.ceil(maxH / (sheetH + gap));

          const layerColor = isSelected ? '#ff8c00' : (
            config.material === 'plasterboard' ? '#eeeeee' : (
              config.material.startsWith('osb') ? '#bfa37a' : '#8b5a2b'
            )
          );

          for (let r = 0; r < numRows; r++) {
            const py = r * (sheetH + gap);
            if (py >= maxH - 0.01) break;
            const ph = Math.min(sheetH, maxH - py);

            const xOffset = isPanel ? (r % 2) * (sheetW / 2) : 0;
            let px = -xOffset;
            let panelIdx = 0;

            while (px < length) {
              const xStart = Math.max(0, px);
              const xEnd = Math.min(length, px + sheetW);

              if (xEnd - xStart > 0.02) {
                const shape = createPanelShape(xStart, xEnd, py, ph);
                if (shape) {
                  // Offset lining panels slightly away from coplanar timber framing to prevent Z-fighting
                  const zNudge = layer.suffix === 'left' ? -0.0015 : 0.0015;
                  panels.push(
                    <mesh
                      key={`${wallId}-${layer.suffix}-${r}-${panelIdx}`}
                      position={[0, 0, layer.zOffset + zNudge]}
                      castShadow
                      receiveShadow
                      onClick={(e) => {
                        e.stopPropagation();
                        selectObject(wallId, 'wall');
                      }}
                    >
                      <extrudeGeometry args={[shape, { depth: layer.depth, bevelEnabled: false }]} />
                      <meshStandardMaterial
                        color={layerColor}
                        roughness={0.7}
                        transparent={false}
                        opacity={1.0}
                        depthWrite={true}
                      />
                    </mesh>
                  );
                }
              }
              px += sheetW + gap;
              panelIdx++;
            }
          }
          return panels;
        };

        return (
          <group>
            {layers.filter(l => l.depth > 0.001).map((layer) => {
              if (mode === 'sheathing') {
                if (wallCovers.internal.material !== 'none') {
                  return <group key={layer.suffix}>{renderSheathingPanels(layer, wallCovers.internal)}</group>;
                }
                return null;
              }

              const layerColor = isSelected ? '#ff8c00' : layer.color;
              const baseOpacity = isSelected ? Math.min(1.0, layer.opacity + 0.15) : layer.opacity;
              const isTransparent = mode === 'seeThrough';
              const layerOpacity = isTransparent && isHovered ? baseOpacity * 0.25 : baseOpacity;
              const shape = createInternalWallShape(0, 0);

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
                  <extrudeGeometry args={[shape, { depth: layer.depth, bevelEnabled: false }]} />
                  <meshStandardMaterial
                    color={layerColor}
                    roughness={0.7}
                    transparent={isTransparent}
                    opacity={layerOpacity}
                    depthWrite={!isTransparent}
                    side={isTransparent ? DoubleSide : FrontSide}
                  />
                </mesh>
              );
            })}
          </group>
        );
      })()}

      <mesh
        position={[length / 2, wallBaseHeight / 2, 0]}
        onClick={(e) => {
          e.stopPropagation();
          selectObject(wallId, 'wall');
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          selectObject(wallId, 'wall');
          
          const floorPlane = new Plane(new Vector3(0, 1, 0), -floorY);
          const intersection = new Vector3();
          if (e.ray.intersectPlane(floorPlane, intersection)) {
            const offset: [number, number] = [
              wall.start[0] - intersection.x,
              wall.start[1] - intersection.z
            ];
            setControlsEnabled(controls, false);
            startDragging(wallId, 'internalWall', offset);
            capturePointer(e);
          }
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          setControlsEnabled(controls, true);
          stopDragging();
          releasePointer(e);
        }}
        onPointerMove={(e) => {
          if (uiState.isDragging && uiState.draggedId === wallId && uiState.draggedType === 'internalWall') {
            e.stopPropagation();
            const floorPlane = new Plane(new Vector3(0, 1, 0), -floorY);
            const intersection = new Vector3();
            if (e.ray.intersectPlane(floorPlane, intersection)) {
              updateDragPosition([intersection.x, intersection.y, intersection.z]);
            }
          }
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          setIsHovered(true);
          document.body.style.cursor = 'move';
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          setIsHovered(false);
          document.body.style.cursor = 'auto';
        }}
      >
        <boxGeometry args={[length, wallBaseHeight, getInternalWallThickness(wall) + 0.01]} />
        <meshBasicMaterial transparent opacity={0.0} depthWrite={false} />
      </mesh>

      {isSelected && (
        <group>
          <mesh
            position={[0, wallBaseHeight / 2, 0]}
            onPointerDown={(e) => {
              e.stopPropagation();
              setControlsEnabled(controls, false);
              startDragging(wallId, 'internalWallStart');
              capturePointer(e);
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              setControlsEnabled(controls, true);
              stopDragging();
              releasePointer(e);
            }}
            onPointerMove={(e) => {
              if (uiState.isDragging && uiState.draggedId === wallId && uiState.draggedType === 'internalWallStart') {
                e.stopPropagation();
                const floorPlane = new Plane(new Vector3(0, 1, 0), -floorY);
                const intersection = new Vector3();
                if (e.ray.intersectPlane(floorPlane, intersection)) {
                  updateDragPosition([intersection.x, intersection.y, intersection.z]);
                }
              }
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'crosshair';
            }}
            onPointerOut={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'auto';
            }}
          >
            <sphereGeometry args={[0.08, 16, 16]} />
            <meshBasicMaterial color="#3498db" transparent opacity={0.8} depthTest={false} />
          </mesh>

          <mesh
            position={[length, wallBaseHeight / 2, 0]}
            onPointerDown={(e) => {
              e.stopPropagation();
              setControlsEnabled(controls, false);
              startDragging(wallId, 'internalWallEnd');
              capturePointer(e);
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              setControlsEnabled(controls, true);
              stopDragging();
              releasePointer(e);
            }}
            onPointerMove={(e) => {
              if (uiState.isDragging && uiState.draggedId === wallId && uiState.draggedType === 'internalWallEnd') {
                e.stopPropagation();
                const floorPlane = new Plane(new Vector3(0, 1, 0), -floorY);
                const intersection = new Vector3();
                if (e.ray.intersectPlane(floorPlane, intersection)) {
                  updateDragPosition([intersection.x, intersection.y, intersection.z]);
                }
              }
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'crosshair';
            }}
            onPointerOut={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'auto';
            }}
          >
            <sphereGeometry args={[0.08, 16, 16]} />
            <meshBasicMaterial color="#3498db" transparent opacity={0.8} depthTest={false} />
          </mesh>

          <group position={[length / 2, wallBaseHeight, 0]}>
            <mesh position={[0, 0.15, 0]}>
              <cylinderGeometry args={[0.01, 0.01, 0.3, 8]} />
              <meshBasicMaterial color="#2ecc71" depthTest={false} />
            </mesh>
            <mesh
              position={[0, 0.3, 0]}
              onPointerDown={(e) => {
                e.stopPropagation();
                const floorPlane = new Plane(new Vector3(0, 1, 0), -floorY);
                const intersection = new Vector3();
                if (e.ray.intersectPlane(floorPlane, intersection)) {
                  const cx = (wall.start[0] + wall.end[0]) / 2;
                  const cz = (wall.start[1] + wall.end[1]) / 2;
                  const initialAngle = Math.atan2(intersection.z - cz, intersection.x - cx);
                  
                  setControlsEnabled(controls, false);
                  startDragging(wallId, 'internalWallRotate', [initialAngle, rotationY]);
                  capturePointer(e);
                }
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                setControlsEnabled(controls, true);
                stopDragging();
                releasePointer(e);
              }}
              onPointerMove={(e) => {
                if (uiState.isDragging && uiState.draggedId === wallId && uiState.draggedType === 'internalWallRotate') {
                  e.stopPropagation();
                  const floorPlane = new Plane(new Vector3(0, 1, 0), -floorY);
                  const intersection = new Vector3();
                  if (e.ray.intersectPlane(floorPlane, intersection)) {
                    updateDragPosition([intersection.x, intersection.y, intersection.z]);
                  }
                }
              }}
              onPointerOver={(e) => {
                e.stopPropagation();
                document.body.style.cursor = 'grab';
              }}
              onPointerOut={(e) => {
                e.stopPropagation();
                document.body.style.cursor = 'auto';
              }}
            >
              <sphereGeometry args={[0.08, 16, 16]} />
              <meshBasicMaterial color="#2ecc71" transparent opacity={0.8} depthTest={false} />
            </mesh>
          </group>
        </group>
      )}

      {wall.subObjects.map((rawObj) => {
        const isDoor = rawObj.type === 'door';
        const isWindow = rawObj.type === 'window';
        const isOpening = rawObj.type === 'opening';

        const { height: clampedHeight, elevation: clampedElevation } = clampSubObjectVertical(
          rawObj,
          getWallHeightAt(rawObj.position),
          wall.timberSize.thickness,
          topPlateCount
        );
        const obj = { ...rawObj, height: clampedHeight, elevation: clampedElevation };
        const localY = obj.elevation + obj.height / 2;
        const objId = obj.id;

        const defaultColor = isOpening ? '#222222' : (obj.color || '#a0d0f0');
        const objMatProps = getMaterialProps(uiState.selectedId, uiState.seeThroughMode, objId, defaultColor);

        if (isOpening) {
          objMatProps.transparent = true;
          objMatProps.opacity = uiState.selectedId === objId ? 0.3 : 0.0;
          objMatProps.depthWrite = false;
        } else if (isWindow) {
          objMatProps.transparent = true;
          objMatProps.opacity = uiState.selectedId === objId ? 0.8 : 0.4;
        }

        const wallCenterX = startX + obj.position * Math.cos(rotationY);
        const wallCenterZ = startZ - obj.position * Math.sin(rotationY);
        const wallThickness = getInternalWallThickness(wall);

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
                  if (Math.abs(e.ray.direction.dot(normal)) > 0.05 && e.ray.intersectPlane(wallPlane, intersection)) {
                    updateDragPosition([intersection.x, intersection.y, intersection.z]);
                  } else {
                    // Fallback for top-down / grazing views where camera ray is parallel to the vertical wall plane
                    const horizontalPlane = new Plane(new Vector3(0, 1, 0), -(floorY + localY));
                    if (e.ray.intersectPlane(horizontalPlane, intersection)) {
                      updateDragPosition([intersection.x, floorY + localY, intersection.z]);
                    }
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
              <boxGeometry args={[obj.width, obj.height, wallThickness + 0.08]} />
              <meshBasicMaterial transparent={true} opacity={0} depthWrite={false} />
            </mesh>

            {isOpening && (
              <group>
                <mesh position={[0, obj.height / 2 - 0.02, 0]}>
                  <boxGeometry args={[obj.width, 0.04, wallThickness + 0.02]} />
                  <meshStandardMaterial color={uiState.selectedId === objId ? '#ff8c00' : '#444444'} roughness={0.7} />
                </mesh>
                <mesh position={[0, -obj.height / 2 + 0.02, 0]}>
                  <boxGeometry args={[obj.width, 0.04, wallThickness + 0.02]} />
                  <meshStandardMaterial color={uiState.selectedId === objId ? '#ff8c00' : '#444444'} roughness={0.7} />
                </mesh>
                <mesh position={[-obj.width / 2 + 0.02, 0, 0]}>
                  <boxGeometry args={[0.04, Math.max(0.02, obj.height - 0.08), wallThickness + 0.02]} />
                  <meshStandardMaterial color={uiState.selectedId === objId ? '#ff8c00' : '#444444'} roughness={0.7} />
                </mesh>
                <mesh position={[obj.width / 2 - 0.02, 0, 0]}>
                  <boxGeometry args={[0.04, Math.max(0.02, obj.height - 0.08), wallThickness + 0.02]} />
                  <meshStandardMaterial color={uiState.selectedId === objId ? '#ff8c00' : '#444444'} roughness={0.7} />
                </mesh>
              </group>
            )}

            {isWindow && (
              <mesh>
                <boxGeometry args={[obj.width - 0.08, obj.height - 0.08, 0.02]} />
                <meshStandardMaterial
                  color={objMatProps.color}
                  transparent={objMatProps.transparent}
                  opacity={objMatProps.opacity}
                  roughness={0.1}
                  metalness={0.9}
                />
              </mesh>
            )}

            {isDoor && (
              <group position={[-obj.width / 2, 0, 0]} rotation={[0, isSelected ? Math.PI / 4 : 0, 0]}>
                <mesh position={[obj.width / 2, 0, 0]}>
                  <boxGeometry args={[obj.width - 0.02, obj.height - 0.02, 0.04]} />
                  <meshStandardMaterial
                    color={uiState.selectedId === objId ? '#ff8c00' : '#8b4513'}
                    roughness={0.6}
                  />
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

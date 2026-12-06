import { useMemo } from 'react';
import { Shape, Path } from 'three';
import { useProjectStore } from '../store';
import FloorRenderer from './renderer/FloorRenderer';
import WallRenderer from './renderer/WallRenderer';
import InternalWallRenderer from './renderer/InternalWallRenderer';
import RoofRenderer from './renderer/RoofRenderer';
import FramingRenderer from './renderer/FramingRenderer';
import { getMaterialProps } from './renderer/materialProps';
import { getFloorJoistHeightAtLevel, getTotalBuildingWallHeight, isRoofFloorEnabled } from '../utils/wallGeometry';

export default function BuildingRenderer() {
  const dimensions = useProjectStore((state) => state.dimensions);
  const floors = useProjectStore((state) => state.floors);
  const roof = useProjectStore((state) => state.roof);
  const wallLayers = useProjectStore((state) => state.wallLayers);
  const structuralConfig = useProjectStore((state) => state.structuralConfig);
  const viewMode = useProjectStore((state) => state.uiState.viewMode);
  const currentFloorView = useProjectStore((state) => state.uiState.currentFloorView);
  const selectedId = useProjectStore((state) => state.uiState.selectedId);
  const seeThroughMode = useProjectStore((state) => state.uiState.seeThroughMode);
  const selectObject = useProjectStore((state) => state.selectObject);

  const { width, depth } = dimensions;
  const totalFloors = floors.length;
  const topElevation = getTotalBuildingWallHeight(floors, dimensions, structuralConfig);
  const joistHeight = getFloorJoistHeightAtLevel(totalFloors, floors, roof, structuralConfig);

  // In topDown view, we only want to show the active floor (defaulting to floor 0 if none is selected)
  const activeFloorLevel = viewMode === 'topDown'
    ? (currentFloorView === -1 ? 0 : currentFloorView)
    : currentFloorView;

  const visibleFloors = activeFloorLevel === -1
    ? floors
    : floors.filter((f) => f.level === activeFloorLevel);

  const roofFloorEnabled = isRoofFloorEnabled(roof);
  const ceilingExtrudeArgs = useMemo<[Shape, { depth: number; bevelEnabled: false }] | null>(() => {
    if (!roofFloorEnabled) return null;
    const T_total = wallLayers.outer + wallLayers.middle + wallLayers.inner;
    const outerW = width + T_total - 2 * wallLayers.outer;
    const outerD = depth + T_total - 2 * wallLayers.outer;

    const ceilingShape = new Shape();
    ceilingShape.moveTo(-outerW / 2, -outerD / 2);
    ceilingShape.lineTo(outerW / 2, -outerD / 2);
    ceilingShape.lineTo(outerW / 2, outerD / 2);
    ceilingShape.lineTo(-outerW / 2, outerD / 2);
    ceilingShape.closePath();

    if (roof.roofOpening) {
      const opening = roof.roofOpening;
      const xStart = opening.x - opening.width / 2;
      const xEnd = opening.x + opening.width / 2;
      // Mesh is rotated -PI/2 around X, mapping shape +Y to world -Z, so negate opening.z
      const yStart = -opening.z - opening.depth / 2;
      const yEnd = -opening.z + opening.depth / 2;

      const holePath = new Path();
      holePath.moveTo(xStart, yStart);
      holePath.lineTo(xStart, yEnd);
      holePath.lineTo(xEnd, yEnd);
      holePath.lineTo(xEnd, yStart);
      holePath.closePath();
      ceilingShape.holes.push(holePath);
    }

    return [ceilingShape, { depth: joistHeight, bevelEnabled: false }];
  }, [roofFloorEnabled, width, depth, wallLayers, roof.roofOpening, joistHeight]);

  return (
    <group>
      {/* Floors and their walls */}
      {visibleFloors.map((floor) => (
        <group key={floor.id}>
          <FloorRenderer floor={floor} />
          {floor.walls.map((wall) => (
            <WallRenderer key={wall.id} wall={wall} level={floor.level} floorId={floor.id} />
          ))}
          {(floor.internalWalls || []).map((wall) => (
            <InternalWallRenderer key={wall.id} wall={wall} level={floor.level} />
          ))}
        </group>
      ))}

      {/* Ceiling Floor Slab (Attic floor / floor of roof) */}
      {ceilingExtrudeArgs && viewMode !== 'topDown' && (currentFloorView === -1 || currentFloorView === totalFloors) && (() => {
        const matProps = getMaterialProps(selectedId, seeThroughMode, 'floor-roof', '#666666');

        return (
          <group key="floor-roof-group">
            {seeThroughMode !== 'studsOnly' && seeThroughMode !== 'sheathing' && (
              <mesh
                position={[0, topElevation - joistHeight, 0]}
                rotation={[-Math.PI / 2, 0, 0]}
                castShadow
                receiveShadow
                onClick={(e) => {
                  e.stopPropagation();
                  selectObject('floor-roof', 'floor');
                }}
              >
                <extrudeGeometry args={ceilingExtrudeArgs} />
                <meshStandardMaterial key={matProps.transparent ? 'transparent' : 'opaque'} {...matProps} roughness={0.8} />
              </mesh>
            )}
          </group>
        );
      })()}
      
      {/* Roof: only render if we are viewing all floors or the highest floor */}
      {viewMode !== 'topDown' && (currentFloorView === -1 || currentFloorView === totalFloors - 1 || currentFloorView === totalFloors) && <RoofRenderer />}

      {/* 2x4 Framing & Foundation Layer */}
      <FramingRenderer />
    </group>
  );
}

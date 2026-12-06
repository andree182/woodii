import { useMemo } from 'react';
import { Floor } from '../../types';
import { useProjectStore } from '../../store';
import { Shape, Path } from 'three';
import { getMaterialProps } from './materialProps';
import { getFloorBaseElevation, getFloorHeight, getFloorJoistHeightAtLevel } from '../../utils/wallGeometry';

export default function FloorRenderer({ floor }: { floor: Floor }) {
  const dimensions = useProjectStore((state) => state.dimensions);
  const floors = useProjectStore((state) => state.floors);
  const roof = useProjectStore((state) => state.roof);
  const wallLayers = useProjectStore((state) => state.wallLayers);
  const structuralConfig = useProjectStore((state) => state.structuralConfig);
  const selectObject = useProjectStore((state) => state.selectObject);
  const selectedId = useProjectStore((state) => state.uiState.selectedId);
  const seeThroughMode = useProjectStore((state) => state.uiState.seeThroughMode);

  const { width, depth } = dimensions;
  const floorY = getFloorBaseElevation(floors, floor.level, dimensions, structuralConfig);
  const joistHeight = getFloorJoistHeightAtLevel(floor.level, floors, roof, structuralConfig);
  const matProps = getMaterialProps(selectedId, seeThroughMode, floor.id, '#555555');

  const floorExtrudeArgs = useMemo<[Shape, { depth: number; bevelEnabled: false }]>(() => {
    const T_total = wallLayers.outer + wallLayers.middle + wallLayers.inner;
    const outerW = width + T_total - 2 * wallLayers.outer;
    const outerD = depth + T_total - 2 * wallLayers.outer;

    const floorShape = new Shape();
    floorShape.moveTo(-outerW / 2, -outerD / 2);
    floorShape.lineTo(outerW / 2, -outerD / 2);
    floorShape.lineTo(outerW / 2, outerD / 2);
    floorShape.lineTo(-outerW / 2, outerD / 2);
    floorShape.closePath();

    if (floor.floorOpening) {
      const opening = floor.floorOpening;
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

      floorShape.holes.push(holePath);
    }

    return [floorShape, { depth: joistHeight, bevelEnabled: false }];
  }, [width, depth, wallLayers, floor.floorOpening, joistHeight]);

  return (
    <group>
      {seeThroughMode !== 'studsOnly' && seeThroughMode !== 'sheathing' && (
        <mesh
          position={[0, floorY - joistHeight, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          castShadow
          receiveShadow
          onClick={(e) => {
            e.stopPropagation();
            selectObject(floor.id, 'floor');
          }}
        >
          <extrudeGeometry args={floorExtrudeArgs} />
          <meshStandardMaterial key={matProps.transparent ? 'transparent' : 'opaque'} {...matProps} roughness={0.8} />
        </mesh>
      )}

      {floor.level > 0 && floor.floorOpening && (() => {
        const opening = floor.floorOpening;
        const prevFloor = floors.find((f) => f.level === floor.level - 1);
        const prevFloorY = getFloorBaseElevation(floors, floor.level - 1, dimensions, structuralConfig);
        const prevFloorH = getFloorHeight(prevFloor, dimensions);
        const numSteps = 12;
        const stepHeight = prevFloorH / numSteps;
        const stepDepth = opening.depth / numSteps;
        const steps = [];
        
        for (let i = 0; i < numSteps; i++) {
          const stepY = prevFloorY + i * stepHeight + stepHeight / 2;
          const stepZ = opening.z - opening.depth / 2 + i * stepDepth + stepDepth / 2;
          const stepX = opening.x;
          
          steps.push(
            <mesh
              key={`step-${floor.id}-${i}`}
              position={[stepX, stepY, stepZ]}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[opening.width - 0.05, 0.04, stepDepth]} />
              <meshStandardMaterial color="#8b5a2b" roughness={0.9} />
            </mesh>
          );
        }
        return <group>{steps}</group>;
      })()}
    </group>
  );
}

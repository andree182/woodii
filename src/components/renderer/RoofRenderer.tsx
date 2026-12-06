import { useMemo, useState } from 'react';
import { useProjectStore } from '../../store';
import { getMaterialProps } from './materialProps';
import { isRoofFloorEnabled, resolveRoofCovers } from '../../utils/wallGeometry';
import { computeRoofEnvelope, computeRoofExteriorPlacement } from '../../utils/framing/roofGenerator';
import { RoofFasciaBoards } from './roof/RoofTrims';
import { RoofEaveFlashing } from './roof/RoofFlashing';
import { RoofGutters } from './roof/RoofGutters';
import { RoofGableFillings, RoofRidgeCap, RoofSlopeAssembly } from './roof/RoofSlopes';

export default function RoofRenderer() {
  const [hoveredPart, setHoveredPart] = useState<string | null>(null);
  const dimensions = useProjectStore((state) => state.dimensions);
  const floors = useProjectStore((state) => state.floors);
  const roof = useProjectStore((state) => state.roof);
  const selectedId = useProjectStore((state) => state.uiState.selectedId);
  const mode = useProjectStore((state) => state.uiState.seeThroughMode);
  const wallLayers = useProjectStore((state) => state.wallLayers);
  const wallPreset = useProjectStore((state) => state.wallPreset);
  const wallCovers = useProjectStore((state) => state.wallCovers);
  const topCover = useProjectStore((state) => state.topCover);
  const rawRoofCovers = useProjectStore((state) => state.roofCovers);
  const structuralConfig = useProjectStore((state) => state.structuralConfig);
  const selectObject = useProjectStore((state) => state.selectObject);

  const roofCovers = useMemo(() => resolveRoofCovers(rawRoofCovers), [rawRoofCovers]);
  const envelope = useMemo(
    () =>
      computeRoofEnvelope({
        dimensions,
        floors,
        roof,
        wallLayers,
        topCover,
        roofCovers,
        structuralConfig,
      }),
    [dimensions, floors, roof, wallLayers, topCover, roofCovers, structuralConfig]
  );
  const exteriorPlacement = useMemo(
    () => computeRoofExteriorPlacement(envelope, roofCovers, roof.type, mode),
    [envelope, roofCovers, roof.type, mode]
  );

  if (mode === 'studsOnly') return null;

  const { depth } = dimensions;
  const { overhang: eaveOverhang, inclination, type } = roof;
  const angleRad = (inclination * Math.PI) / 180;
  const matProps = getMaterialProps(selectedId, mode, 'roof', '#a05040');
  const isSelected = selectedId === 'roof';
  const handleSelectRoof = () => selectObject('roof', 'roof');
  const handleHoverStart = (partKey: string) => setHoveredPart(partKey);
  const handleHoverEnd = (partKey: string) => {
    setHoveredPart((prev) => (prev === partKey ? null : prev));
  };

  if (type === 'flat') {
    return (
      <group onClick={(e) => { e.stopPropagation(); handleSelectRoof(); }}>
        <RoofSlopeAssembly
          partKey="flat"
          posX={envelope.flatPosX}
          posY={envelope.flatPosY}
          rotation={[0, 0, -angleRad]}
          angleRad={angleRad}
          eaveOverhang={eaveOverhang}
          envelope={envelope}
          topCover={topCover}
          roofCovers={roofCovers}
          mode={mode}
          isSelected={isSelected}
          isHovered={hoveredPart === 'flat'}
          matProps={matProps}
          isFlat={true}
          onSelect={handleSelectRoof}
          onHoverStart={handleHoverStart}
          onHoverEnd={handleHoverEnd}
        />

        <RoofFasciaBoards fasciaBoards={exteriorPlacement.fasciaBoards} />

        <RoofEaveFlashing
          keyPrefix="flat-low"
          signX={1}
          envelope={envelope}
          yTopEave={envelope.yTopRight}
          angleRad={angleRad}
          roofCovers={roofCovers}
          mode={mode}
          slopeDownTowardSignX={true}
        />
        <RoofEaveFlashing
          keyPrefix="flat-high"
          signX={-1}
          envelope={envelope}
          yTopEave={envelope.yTopLeft}
          angleRad={angleRad}
          roofCovers={roofCovers}
          mode={mode}
          slopeDownTowardSignX={false}
        />

        <RoofGutters
          gutterRuns={exteriorPlacement.gutterRuns}
          envelope={envelope}
          depth={depth}
          roofCovers={roofCovers}
        />
      </group>
    );
  }

  return (
    <group onClick={(e) => { e.stopPropagation(); handleSelectRoof(); }}>
      <RoofSlopeAssembly
        partKey="right"
        posX={0}
        posY={envelope.saddleRidgeY}
        rotation={[0, 0, -angleRad]}
        angleRad={angleRad}
        eaveOverhang={eaveOverhang}
        envelope={envelope}
        topCover={topCover}
        roofCovers={roofCovers}
        mode={mode}
        isSelected={isSelected}
        isHovered={hoveredPart === 'right'}
        matProps={matProps}
        onSelect={handleSelectRoof}
        onHoverStart={handleHoverStart}
        onHoverEnd={handleHoverEnd}
      />
      <RoofSlopeAssembly
        partKey="left"
        posX={0}
        posY={envelope.saddleRidgeY}
        rotation={[0, Math.PI, -angleRad]}
        angleRad={angleRad}
        eaveOverhang={eaveOverhang}
        envelope={envelope}
        topCover={topCover}
        roofCovers={roofCovers}
        mode={mode}
        isSelected={isSelected}
        isHovered={hoveredPart === 'left'}
        matProps={matProps}
        onSelect={handleSelectRoof}
        onHoverStart={handleHoverStart}
        onHoverEnd={handleHoverEnd}
      />

      {(mode === 'sheathing' || mode === 'solid') && (
        <RoofRidgeCap
          ridgeLenZ={envelope.roofDepth}
          ridgeApexY={envelope.ridgeApexY}
          angleRad={angleRad}
          topCover={topCover}
        />
      )}

      <RoofFasciaBoards fasciaBoards={exteriorPlacement.fasciaBoards} />

      <RoofEaveFlashing
        keyPrefix="saddle-right"
        signX={1}
        envelope={envelope}
        yTopEave={envelope.yTopRight}
        angleRad={angleRad}
        roofCovers={roofCovers}
        mode={mode}
        slopeDownTowardSignX={true}
      />
      <RoofEaveFlashing
        keyPrefix="saddle-left"
        signX={-1}
        envelope={envelope}
        yTopEave={envelope.yTopLeft}
        angleRad={angleRad}
        roofCovers={roofCovers}
        mode={mode}
        slopeDownTowardSignX={true}
      />

      <RoofGutters
        gutterRuns={exteriorPlacement.gutterRuns}
        envelope={envelope}
        depth={depth}
        roofCovers={roofCovers}
      />

      {!matProps.wireframe && isRoofFloorEnabled(roof) && (
        <RoofGableFillings
          envelope={envelope}
          depth={depth}
          angleRad={angleRad}
          wallLayers={wallLayers}
          wallPreset={wallPreset}
          wallCovers={wallCovers}
          mode={mode}
          isSelected={isSelected}
          hoveredPart={hoveredPart}
          onHoverStart={handleHoverStart}
          onHoverEnd={handleHoverEnd}
        />
      )}
    </group>
  );
}

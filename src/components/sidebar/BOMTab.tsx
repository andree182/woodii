import { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useProjectStore } from '../../store';
import { FramingMember } from '../../utils/framingEngine';
import { useFraming } from '../../utils/useFraming';
import {
  getFloorBaseElevation,
  getFloorHeight,
  getFloorJoistHeightAtLevel,
  getWallDisplayTitle,
  getWallLength,
  isRoofFloorEnabled,
} from '../../utils/wallGeometry';
import {
  AnyWall,
  countProjectOpenings,
  groupFramingByCut,
} from './bom/bomUtils';
import { exportBlueprintToPrintWindow } from './bom/blueprintExport';
import WallDrawing from './bom/WallDrawing';
import RoofDrawing from './bom/RoofDrawing';
import FloorDrawing from './bom/FloorDrawing';
import {
  GlobalBOMTable,
  WallFramingCutList,
  JoistsCutList,
  RoofCutList,
  ScrewsCutList,
} from './bom/BOMTables';
import CoversInstallationPlan from './bom/CoversInstallationPlan';

interface WallAccordionCardProps {
  wall: AnyWall;
  wallKey: string;
  wallTitle: string;
  wallMembers: FramingMember[];
  heightPerFloor: number;
  floorBaseY?: number;
  isSelected: boolean;
  isExpanded: boolean;
  marginTop?: string;
  onToggle: () => void;
  getCutIdentifier: (nominal: string, length: number) => string;
}

function WallAccordionCard({
  wall,
  wallTitle,
  wallMembers,
  heightPerFloor,
  floorBaseY,
  isSelected,
  isExpanded,
  marginTop,
  onToggle,
  getCutIdentifier,
}: WallAccordionCardProps) {
  const wallLength = getWallLength(wall);

  return (
    <div
      style={{
        backgroundColor: isSelected ? '#26211a' : '#1e1e1e',
        borderRadius: '6px',
        border: isSelected ? '1px solid #ff8c00' : '1px solid #333',
        boxShadow: isSelected ? '0 0 8px rgba(255, 140, 0, 0.2)' : 'none',
        overflow: 'hidden',
        marginTop,
      }}
    >
      <div
        onClick={onToggle}
        style={{
          padding: '10px 12px',
          backgroundColor: isSelected ? '#3a2d1d' : '#2a2a2a',
          cursor: 'pointer',
          display: 'flex',
          justifySelf: 'stretch',
          justifyContent: 'space-between',
          alignItems: 'center',
          width: '100%',
          boxSizing: 'border-box',
        }}
      >
        <div>
          <strong style={{ fontSize: '11px', color: isSelected ? '#ff8c00' : '#eee' }}>{wallTitle}</strong>
          <span style={{ fontSize: '10px', color: '#888', marginLeft: '8px' }}>
            ({wallLength.toFixed(2)}m, {wallMembers.length} pcs)
          </span>
        </div>
        <span style={{ fontSize: '10px', color: '#ff8c00' }}>
          {isExpanded ? '▲ Collapse' : '▼ Expand'}
        </span>
      </div>

      {isExpanded && (
        <div style={{ padding: '10px', backgroundColor: '#151515', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {wall.subObjects.length > 0 && (
            <div style={{ fontSize: '10px', color: '#aaa', backgroundColor: '#222', padding: '6px 8px', borderRadius: '4px', borderLeft: '3px solid #ff8c00' }}>
              <strong>Openings:</strong>{' '}
              {wall.subObjects
                .map((obj) => `${obj.type.toUpperCase()} (W: ${obj.width.toFixed(2)}m, H: ${obj.height.toFixed(2)}m, Pos: ${obj.position.toFixed(2)}m)`)
                .join(', ')}
            </div>
          )}
          {wallMembers.length > 0 && (
            <WallDrawing
              wall={wall}
              wallMembers={wallMembers}
              heightPerFloor={heightPerFloor}
              floorBaseY={floorBaseY}
              getCutIdentifier={getCutIdentifier}
            />
          )}
          {wallMembers.length === 0 ? (
            <p style={{ fontSize: '11px', color: '#666', fontStyle: 'italic', margin: 0 }}>
              No framing generated for this wall.
            </p>
          ) : (
            <WallFramingCutList members={wallMembers} wall={wall} getCutIdentifier={getCutIdentifier} />
          )}
        </div>
      )}
    </div>
  );
}

export default function BOMTab() {
  const [bomViewMode, setBomViewMode] = useState<'global' | 'walls' | 'installation'>('walls');
  const [expandedWalls, setExpandedWalls] = useState<Record<string, boolean>>({});

  const {
    dimensions,
    floors,
    roof,
    wallLayers,
    structuralConfig,
    topCover,
    roofCovers,
    selectedId,
    selectedType,
    selectObject,
  } = useProjectStore(
    useShallow((state) => ({
      dimensions: state.dimensions,
      floors: state.floors,
      roof: state.roof,
      wallLayers: state.wallLayers,
      structuralConfig: state.structuralConfig,
      topCover: state.topCover,
      roofCovers: state.roofCovers,
      selectedId: state.uiState.selectedId,
      selectedType: state.uiState.selectedType,
      selectObject: state.selectObject,
    }))
  );

  // Memoized framing & BOM grouping (unaffected by selection or unrelated UI changes)
  const framing = useFraming();
  const drawingState = useMemo(
    () => useProjectStore.getState(),
    // Re-snapshot when any geometry/framing input changes so SVG drawings stay in sync
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dimensions, floors, roof, wallLayers, structuralConfig, topCover, roofCovers]
  );

  const {
    bomListWithIds,
    total2x4Length,
    total2x6Length,
    total2x4Count,
    total2x6Count,
    getCutIdentifier,
    foundationList,
    floorList,
    wallList,
    roofList,
    screwCount,
  } = useMemo(() => {
    const allCuts = groupFramingByCut(framing);
    let len2x4 = 0;
    let len2x6 = 0;
    let cnt2x4 = 0;
    let cnt2x6 = 0;

    allCuts.forEach((item) => {
      if (item.nominal.includes('2x4')) {
        len2x4 += item.length * item.count;
        cnt2x4 += item.count;
      } else if (item.nominal.includes('2x6')) {
        len2x6 += item.length * item.count;
        cnt2x6 += item.count;
      }
    });

    const getId = (nominal: string, length: number) => {
      const found = allCuts.find(
        (item) => item.nominal === nominal && item.length.toFixed(2) === length.toFixed(2)
      );
      return found ? found.idNum : '';
    };

    return {
      bomListWithIds: allCuts,
      total2x4Length: len2x4,
      total2x6Length: len2x6,
      total2x4Count: cnt2x4,
      total2x6Count: cnt2x6,
      getCutIdentifier: getId,
      foundationList: groupFramingByCut(framing.filter((m) => m.type === 'screw'), getId),
      floorList: groupFramingByCut(
        framing.filter((m) => m.floorId && !m.wallId && (m.type === 'joist' || m.type === 'header')),
        getId
      ),
      wallList: groupFramingByCut(framing.filter((m) => Boolean(m.wallId)), getId),
      roofList: groupFramingByCut(framing.filter((m) => !m.floorId && !m.wallId && m.type !== 'screw'), getId),
      screwCount: framing.filter((m) => m.type === 'screw').length,
    };
  }, [framing]);

  const handleExportBlueprint = () => {
    exportBlueprintToPrintWindow(
      useProjectStore.getState(),
      framing,
      { foundationList, floorList, wallList, roofList },
      getCutIdentifier
    );
  };

  const { doorCount, windowCount, openingCount } = useMemo(() => countProjectOpenings(floors), [floors]);

  const toggleSelectableSection = (
    key: string,
    targetId: string,
    targetType: 'wall' | 'floor' | 'roof',
    currentlySelected: boolean
  ) => {
    if (currentlySelected) {
      selectObject(null, null);
      setExpandedWalls((prev) => ({ ...prev, [key]: false }));
    } else {
      selectObject(targetId, targetType);
      setExpandedWalls((prev) => ({ ...prev, [key]: true }));
    }
  };

  return (
    <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '20px', flex: 1, overflowY: 'auto' }}>
      {/* Material Take-off List */}
      <section style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <h3 style={{ margin: 0, fontSize: '14px', textTransform: 'uppercase', color: '#ff8c00', letterSpacing: '0.05em' }}>
            Material Take-off (BOM)
          </h3>
          <button
            onClick={handleExportBlueprint}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = '#e07b00';
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(255, 140, 0, 0.5)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = '#ff8c00';
              e.currentTarget.style.boxShadow = '0 2px 8px rgba(255, 140, 0, 0.3)';
            }}
            style={{
              padding: '6px 12px',
              backgroundColor: '#ff8c00',
              color: '#000',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
              fontWeight: 700,
              fontSize: '11px',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              textTransform: 'uppercase',
              letterSpacing: '0.02em',
              transition: 'all 0.2s ease',
              boxShadow: '0 2px 8px rgba(255, 140, 0, 0.3)',
            }}
          >
            🖨️ Export PDF / Print
          </button>
        </div>

        {/* View Mode Toggle */}
        <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
          {([
            { id: 'walls', label: 'Wall-by-Wall Plans' },
            { id: 'global', label: 'Global Cut List' },
            { id: 'installation', label: 'Installation Plan' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setBomViewMode(tab.id)}
              style={{
                flex: 1,
                padding: '8px',
                backgroundColor: bomViewMode === tab.id ? '#ff8c00' : '#333',
                color: bomViewMode === tab.id ? '#000' : '#ccc',
                border: 'none',
                borderRadius: '4px',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '11px',
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {bomListWithIds.length === 0 ? (
          <p style={{ fontSize: '12px', color: '#666', fontStyle: 'italic' }}>No framing members generated.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {bomViewMode !== 'installation' && (
              <div
                style={{
                  backgroundColor: '#1a1a1a',
                  padding: '12px',
                  borderRadius: '6px',
                  border: '1px solid #333',
                  fontSize: '11px',
                  color: '#ccc',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <div><strong>Total 2x4 Lumber:</strong> {total2x4Length.toFixed(2)}m ({total2x4Count} pcs)</div>
                <div><strong>Total 2x6 Lumber:</strong> {total2x6Length.toFixed(2)}m ({total2x6Count} pcs)</div>
                <div style={{ borderTop: '1px solid #2a2a2a', marginTop: '6px', paddingTop: '6px' }}>
                  <strong>Hardware & Openings:</strong>
                  <ul style={{ margin: '4px 0 0 12px', padding: 0 }}>
                    {doorCount > 0 && <li>Doors: {doorCount}</li>}
                    {windowCount > 0 && <li>Windows: {windowCount}</li>}
                    {openingCount > 0 && <li>Empty openings: {openingCount}</li>}
                    {screwCount > 0 && <li>Ground screws: {screwCount}</li>}
                  </ul>
                </div>
              </div>
            )}

            {bomViewMode === 'walls' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginTop: '4px' }}>
                {floors.map((floor) => {
                  const floorJoists = framing.filter(
                    (m) => m.floorId === floor.id && !m.wallId && (m.type === 'joist' || m.type === 'header') && !m.id.startsWith('roof-')
                  );
                  const foundationScrews = framing.filter((m) => m.floorId === floor.id && m.type === 'screw');

                  return (
                    <div key={floor.id} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div
                        style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          color: '#ff8c00',
                          borderBottom: '1px solid #444',
                          paddingBottom: '4px',
                          marginTop: '8px',
                        }}
                      >
                        {floor.level === 0 ? 'Ground Floor' : `Floor ${floor.level + 1}`}
                      </div>

                      {/* Floor Joists Frame */}
                      {floorJoists.length > 0 && (() => {
                        const joistsKey = `${floor.id}-joists`;
                        const isJoistsSelected = selectedType === 'floor' && selectedId === floor.id;
                        const isExpanded = expandedWalls[joistsKey] || isJoistsSelected;

                        return (
                          <div
                            style={{
                              backgroundColor: isJoistsSelected ? '#26211a' : '#1e1e1e',
                              borderRadius: '6px',
                              border: isJoistsSelected ? '1px solid #ff8c00' : '1px solid #333',
                              boxShadow: isJoistsSelected ? '0 0 8px rgba(255, 140, 0, 0.2)' : 'none',
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              onClick={() => toggleSelectableSection(joistsKey, floor.id, 'floor', isJoistsSelected)}
                              style={{
                                padding: '10px 12px',
                                backgroundColor: isJoistsSelected ? '#3a2d1d' : '#2a2a2a',
                                cursor: 'pointer',
                                display: 'flex',
                                justifySelf: 'stretch',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                width: '100%',
                                boxSizing: 'border-box',
                              }}
                            >
                              <div>
                                <strong style={{ fontSize: '11px', color: isJoistsSelected ? '#ff8c00' : '#eee' }}>
                                  Floor Joists Frame
                                </strong>
                                <span style={{ fontSize: '10px', color: '#888', marginLeft: '8px' }}>
                                  ({floorJoists.length} pcs)
                                </span>
                              </div>
                              <span style={{ fontSize: '10px', color: '#ff8c00' }}>
                                {isExpanded ? '▲ Collapse' : '▼ Expand'}
                              </span>
                            </div>
                            {isExpanded && (
                              <div style={{ padding: '10px', backgroundColor: '#151515' }}>
                                <FloorDrawing
                                  title={floor.level === 0 ? 'Ground Floor Frame' : `Floor ${floor.level + 1} Frame`}
                                  floorKey={floor.id}
                                  state={drawingState}
                                  floorMembers={floorJoists}
                                  opening={floor.floorOpening}
                                  joistHeight={getFloorJoistHeightAtLevel(floor.level, floors, roof, structuralConfig)}
                                  getCutIdentifier={getCutIdentifier}
                                />
                                <JoistsCutList joists={floorJoists} getCutIdentifier={getCutIdentifier} />
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Foundation Screws (Floor 0 only) */}
                      {floor.level === 0 && foundationScrews.length > 0 && (() => {
                        const isScrewsExpanded = Boolean(expandedWalls['foundation-screws']);
                        return (
                          <div
                            style={{
                              backgroundColor: '#1e1e1e',
                              borderRadius: '6px',
                              border: '1px solid #333',
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              onClick={() =>
                                setExpandedWalls((prev) => ({
                                  ...prev,
                                  'foundation-screws': !prev['foundation-screws'],
                                }))
                              }
                              style={{
                                padding: '10px 12px',
                                backgroundColor: '#2a2a2a',
                                cursor: 'pointer',
                                display: 'flex',
                                justifySelf: 'stretch',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                width: '100%',
                                boxSizing: 'border-box',
                              }}
                            >
                              <div>
                                <strong style={{ fontSize: '11px', color: '#eee' }}>Ground Screws Foundation</strong>
                                <span style={{ fontSize: '10px', color: '#888', marginLeft: '8px' }}>
                                  ({foundationScrews.length} screws)
                                </span>
                              </div>
                              <span style={{ fontSize: '10px', color: '#ff8c00' }}>
                                {isScrewsExpanded ? '▲ Collapse' : '▼ Expand'}
                              </span>
                            </div>
                            {isScrewsExpanded && (
                              <div style={{ padding: '10px', backgroundColor: '#151515' }}>
                                <ScrewsCutList screws={foundationScrews} getCutIdentifier={getCutIdentifier} />
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Outer Wall Framing */}
                      {floor.walls.map((wall) => {
                        const wallKey = `${floor.id}-${wall.id}`;
                        const wallMembers = framing.filter((m) => m.floorId === floor.id && m.wallId === wall.id);
                        const isWallSelected = selectedType === 'wall' && selectedId === wallKey;
                        const isExpanded = Boolean(expandedWalls[wallKey]) || isWallSelected;
                        const floorH = getFloorHeight(floor, dimensions);
                        const floorBaseY = getFloorBaseElevation(floors, floor.level, dimensions, structuralConfig);

                        return (
                          <WallAccordionCard
                            key={wall.id}
                            wall={wall}
                            wallKey={wallKey}
                            wallTitle={getWallDisplayTitle(wall.id)}
                            wallMembers={wallMembers}
                            heightPerFloor={floorH}
                            floorBaseY={floorBaseY}
                            isSelected={isWallSelected}
                            isExpanded={isExpanded}
                            onToggle={() => toggleSelectableSection(wallKey, wallKey, 'wall', isWallSelected)}
                            getCutIdentifier={getCutIdentifier}
                          />
                        );
                      })}

                      {/* Partition Wall Framing */}
                      {(floor.internalWalls || []).map((wall, idx) => {
                        const wallKey = wall.id;
                        const wallMembers = framing.filter((m) => m.floorId === floor.id && m.wallId === wall.id);
                        const isWallSelected = selectedType === 'wall' && selectedId === wallKey;
                        const isExpanded = Boolean(expandedWalls[wallKey]) || isWallSelected;
                        const floorH = getFloorHeight(floor, dimensions);
                        const floorBaseY = getFloorBaseElevation(floors, floor.level, dimensions, structuralConfig);

                        return (
                          <WallAccordionCard
                            key={wall.id}
                            wall={wall}
                            wallKey={wallKey}
                            wallTitle={`Partition Wall ${idx + 1}`}
                            wallMembers={wallMembers}
                            heightPerFloor={floorH}
                            floorBaseY={floorBaseY}
                            isSelected={isWallSelected}
                            isExpanded={isExpanded}
                            marginTop="6px"
                            onToggle={() => toggleSelectableSection(wallKey, wallKey, 'wall', isWallSelected)}
                            getCutIdentifier={getCutIdentifier}
                          />
                        );
                      })}
                    </div>
                  );
                })}

                {/* Roof Framing & Roof Floor Frame */}
                {(() => {
                  const roofMembers = framing.filter((m) => !m.floorId && !m.wallId && m.id.startsWith('roof-'));
                  const roofFloorJoists = isRoofFloorEnabled(roof)
                    ? framing.filter((m) => m.floorId === 'floor-roof')
                    : [];
                  if (roofMembers.length === 0 && roofFloorJoists.length === 0) return null;

                  const isRoofSelected = selectedType === 'roof' && selectedId === 'roof';
                  const isExpanded = Boolean(expandedWalls['roof-framing']) || isRoofSelected;
                  const isRoofFloorSelected = selectedType === 'floor' && selectedId === 'floor-roof';
                  const isRoofFloorExpanded = Boolean(expandedWalls['floor-roof-joists']) || isRoofFloorSelected;

                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div
                        style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          color: '#ff8c00',
                          borderBottom: '1px solid #444',
                          paddingBottom: '4px',
                          marginTop: '8px',
                        }}
                      >
                        Roof Framing
                      </div>

                      {roofFloorJoists.length > 0 && (
                        <div
                          style={{
                            backgroundColor: isRoofFloorSelected ? '#26211a' : '#1e1e1e',
                            borderRadius: '6px',
                            border: isRoofFloorSelected ? '1px solid #ff8c00' : '1px solid #333',
                            boxShadow: isRoofFloorSelected ? '0 0 8px rgba(255, 140, 0, 0.2)' : 'none',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            onClick={() => toggleSelectableSection('floor-roof-joists', 'floor-roof', 'floor', isRoofFloorSelected)}
                            style={{
                              padding: '10px 12px',
                              backgroundColor: isRoofFloorSelected ? '#3a2d1d' : '#2a2a2a',
                              cursor: 'pointer',
                              display: 'flex',
                              justifySelf: 'stretch',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              width: '100%',
                              boxSizing: 'border-box',
                            }}
                          >
                            <div>
                              <strong style={{ fontSize: '11px', color: isRoofFloorSelected ? '#ff8c00' : '#eee' }}>
                                Roof Floor Frame (Attic)
                              </strong>
                              <span style={{ fontSize: '10px', color: '#888', marginLeft: '8px' }}>
                                ({roofFloorJoists.length} pcs)
                              </span>
                            </div>
                            <span style={{ fontSize: '10px', color: '#ff8c00' }}>
                              {isRoofFloorExpanded ? '▲ Collapse' : '▼ Expand'}
                            </span>
                          </div>
                          {isRoofFloorExpanded && (
                            <div style={{ padding: '10px', backgroundColor: '#151515' }}>
                              <FloorDrawing
                                title="Roof Floor Frame"
                                floorKey="floor-roof"
                                state={drawingState}
                                floorMembers={roofFloorJoists}
                                opening={roof.roofOpening}
                                joistHeight={getFloorJoistHeightAtLevel(floors.length, floors, roof, structuralConfig)}
                                getCutIdentifier={getCutIdentifier}
                              />
                              <JoistsCutList joists={roofFloorJoists} getCutIdentifier={getCutIdentifier} />
                            </div>
                          )}
                        </div>
                      )}

                      {roofMembers.length > 0 && (
                        <div
                          style={{
                            backgroundColor: isRoofSelected ? '#26211a' : '#1e1e1e',
                            borderRadius: '6px',
                            border: isRoofSelected ? '1px solid #ff8c00' : '1px solid #333',
                            boxShadow: isRoofSelected ? '0 0 8px rgba(255, 140, 0, 0.2)' : 'none',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            onClick={() => toggleSelectableSection('roof-framing', 'roof', 'roof', isRoofSelected)}
                            style={{
                              padding: '10px 12px',
                              backgroundColor: isRoofSelected ? '#3a2d1d' : '#2a2a2a',
                              cursor: 'pointer',
                              display: 'flex',
                              justifySelf: 'stretch',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              width: '100%',
                              boxSizing: 'border-box',
                            }}
                          >
                            <div>
                              <strong style={{ fontSize: '11px', color: isRoofSelected ? '#ff8c00' : '#eee' }}>
                                Roof Truss & Rafters
                              </strong>
                              <span style={{ fontSize: '10px', color: '#888', marginLeft: '8px' }}>
                                ({roofMembers.length} pcs)
                              </span>
                            </div>
                            <span style={{ fontSize: '10px', color: '#ff8c00' }}>
                              {isExpanded ? '▲ Collapse' : '▼ Expand'}
                            </span>
                          </div>
                          {isExpanded && (
                            <div style={{ padding: '10px', backgroundColor: '#151515' }}>
                              <RoofDrawing
                                state={drawingState}
                                roofMembers={roofMembers}
                                getCutIdentifier={getCutIdentifier}
                              />
                              <RoofCutList roofMembers={roofMembers} getCutIdentifier={getCutIdentifier} />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            {bomViewMode === 'global' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                {([
                  { title: 'Foundation & Hardware', list: foundationList },
                  { title: 'Floor Framing', list: floorList },
                  { title: 'Wall Framing', list: wallList },
                  { title: 'Roof Framing', list: roofList },
                ] as const).map(
                  ({ title, list }) =>
                    list.length > 0 && (
                      <div key={title} style={{ backgroundColor: '#1a1a1a', padding: '12px', borderRadius: '6px', border: '1px solid #333' }}>
                        <h4 style={{ margin: '0 0 8px 0', fontSize: '11px', color: '#ff8c00', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700 }}>
                          {title}
                        </h4>
                        <GlobalBOMTable list={list} />
                      </div>
                    )
                )}
              </div>
            )}

            {bomViewMode === 'installation' && <CoversInstallationPlan />}
          </div>
        )}
      </section>
    </div>
  );
}

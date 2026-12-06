import { useShallow } from 'zustand/react/shallow';
import { useProjectStore } from '../../store';
import { FlatRoofStyle, InternalWall, RoofConfig, RoofCoversConfig, SaddleRoofStyle, SubObject, TopCoverConfig, Wall } from '../../types';
import {
  clampOpeningRect,
  getFloorBaseElevation,
  getFloorHeight,
  getFloorJoistHeightAtLevel,
  getOuterWallThickness,
  getWallLength,
  isRoofFloorEnabled,
  resolveRoofCovers,
} from '../../utils/wallGeometry';
import {
  DEFAULT_ATTIC_WIDTH_RATIO,
  DEFAULT_COLLAR_TIE_HEIGHT,
  DEFAULT_MONOPITCH_STUD_COUNT,
  computeCollarTieSpec,
  getGableOverhang,
} from '../../utils/framing/roofGenerator';

export default function SelectionTab() {
  const {
    dimensions,
    roof,
    wallLayers,
    selectedId,
    selectedType,
    floors,
    topCover,
    selectObject,
    addSubObject,
    removeSubObject,
    updateSubObject,
    updateInternalWall,
    removeInternalWall,
    addInternalWall,
    setRoofConfig,
    setTopCoverConfig,
    roofCovers: rawRoofCovers,
    structuralConfig,
    setRoofCoversConfig,
    setFloorOpening,
    setFloorHeight,
    setFloorJoistHeight,
    resetProject,
  } = useProjectStore(
    useShallow((state) => ({
      dimensions: state.dimensions,
      roof: state.roof,
      wallLayers: state.wallLayers,
      selectedId: state.uiState.selectedId,
      selectedType: state.uiState.selectedType,
      floors: state.floors,
      topCover: state.topCover,
      selectObject: state.selectObject,
      addSubObject: state.addSubObject,
      removeSubObject: state.removeSubObject,
      updateSubObject: state.updateSubObject,
      updateInternalWall: state.updateInternalWall,
      removeInternalWall: state.removeInternalWall,
      addInternalWall: state.addInternalWall,
      setRoofConfig: state.setRoofConfig,
      setTopCoverConfig: state.setTopCoverConfig,
      roofCovers: state.roofCovers,
      structuralConfig: state.structuralConfig,
      setRoofCoversConfig: state.setRoofCoversConfig,
      setFloorOpening: state.setFloorOpening,
      setFloorHeight: state.setFloorHeight,
      setFloorJoistHeight: state.setFloorJoistHeight,
      resetProject: state.resetProject,
    }))
  );

  const roofCovers = resolveRoofCovers(rawRoofCovers);

  // Find currently selected object if any
  let selectedWall: Wall | null = null;
  let selectedInternalWall: InternalWall | null = null;
  let selectedSubObj: SubObject | null = null;
  let parentWallIdOfSubObj = '';

  if (selectedType === 'wall' && selectedId) {
    if (selectedId.startsWith('internal-')) {
      for (const floor of floors) {
        const found = (floor.internalWalls || []).find((w) => w.id === selectedId);
        if (found) {
          selectedInternalWall = found;
          break;
        }
      }
    } else {
      // Expected id format: floorId-wallId (e.g. floor-0-wall-front)
      const parts = selectedId.split('-');
      const floorId = `${parts[0]}-${parts[1]}`;
      const wallId = parts.slice(2).join('-');
      const floor = floors.find((f) => f.id === floorId);
      if (floor) {
        selectedWall = floor.walls.find((w) => w.id === wallId) ?? null;
      }
    }
  } else if (selectedType === 'subObject' && selectedId) {
    for (const floor of floors) {
      for (const wall of floor.walls) {
        const found = wall.subObjects.find((obj) => obj.id === selectedId);
        if (found) {
          selectedSubObj = found;
          selectedWall = wall;
          parentWallIdOfSubObj = `${floor.id}-${wall.id}`;
          break;
        }
      }
      if (selectedSubObj) break;

      if (floor.internalWalls) {
        for (const wall of floor.internalWalls) {
          const found = wall.subObjects.find((obj) => obj.id === selectedId);
          if (found) {
            selectedSubObj = found;
            selectedInternalWall = wall;
            parentWallIdOfSubObj = wall.id;
            break;
          }
        }
      }
      if (selectedSubObj) break;
    }
  }

  const handleRoofChange = <K extends keyof RoofConfig>(key: K, val: RoofConfig[K]) => {
    setRoofConfig({ [key]: val });
  };

  return (
    <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '24px', flex: 1, overflowY: 'auto' }}>
      {/* Selected Details Panel */}
      <section style={{
        backgroundColor: '#1e1e1e',
        padding: '16px',
        borderRadius: '8px',
        border: '1px solid #333'
      }}>
        <h3 style={{ margin: '0 0 12px 0', fontSize: '13px', textTransform: 'uppercase', color: '#888' }}>
          Selection Properties
        </h3>

        {!selectedId ? (
          <p style={{ margin: 0, fontSize: '12px', color: '#555', fontStyle: 'italic' }}>
            Click on a wall, door, window, or roof in the 3D viewport to inspect/modify.
          </p>
        ) : (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#f0f0f0', textTransform: 'capitalize' }}>
                {selectedType}: {selectedId.split('-').pop()}
              </span>
              <button
                onClick={() => selectObject(null, null)}
                style={{
                  backgroundColor: 'transparent',
                  border: 'none',
                  color: '#888',
                  cursor: 'pointer',
                  fontSize: '11px'
                }}
              >
                Deselect
              </button>
            </div>
            {selectedType === 'wall' && selectedWall && (() => {
              const parts = selectedId.split('-');
              const wallFloorId = `${parts[0]}-${parts[1]}`;
              const wallFloor = floors.find((f) => f.id === wallFloorId);
              const wallFloorH = getFloorHeight(wallFloor, dimensions);
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <p style={{ margin: 0, fontSize: '12px', color: '#aaa' }}>
                    Wall length: <strong>{getWallLength(selectedWall).toFixed(2)}m</strong>
                  </p>
                  <p style={{ margin: 0, fontSize: '12px', color: '#aaa' }}>
                    Wall thickness: <strong>{selectedWall.thickness.toFixed(2)}m</strong>
                  </p>
                  {wallFloor && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <label style={{ fontSize: '11px', color: '#aaa' }}>Floor / Wall Height (m):</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0.3"
                        max="5.0"
                        value={wallFloorH}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (Number.isFinite(v) && v >= 0.3 && v <= 5.0) {
                            setFloorHeight(wallFloor.id, v);
                          }
                        }}
                        style={{
                          width: '80px',
                          padding: '5px 6px',
                          backgroundColor: '#121212',
                          border: '1px solid #444',
                          borderRadius: '4px',
                          color: '#fff',
                          fontSize: '11px',
                          textAlign: 'right',
                        }}
                      />
                    </div>
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', borderTop: '1px solid #333', paddingTop: '8px' }}>
                    <span style={{ fontSize: '10px', color: '#888', textTransform: 'uppercase', fontWeight: 600 }}>Add Openings:</span>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
                      <button
                        onClick={() => addSubObject(selectedId, 'door')}
                        style={{
                          padding: '6px',
                          backgroundColor: '#2a2a2a',
                          color: '#ccc',
                          border: '1px solid #444',
                          borderRadius: '4px',
                          fontSize: '10px',
                          cursor: 'pointer'
                        }}
                      >
                        + Door
                      </button>
                      <button
                        onClick={() => addSubObject(selectedId, 'window')}
                        style={{
                          padding: '6px',
                          backgroundColor: '#2a2a2a',
                          color: '#ccc',
                          border: '1px solid #444',
                          borderRadius: '4px',
                          fontSize: '10px',
                          cursor: 'pointer'
                        }}
                      >
                        + Window
                      </button>
                      <button
                        onClick={() => addSubObject(selectedId, 'opening')}
                        style={{
                          padding: '6px',
                          backgroundColor: '#2a2a2a',
                          color: '#ccc',
                          border: '1px solid #444',
                          borderRadius: '4px',
                          fontSize: '10px',
                          cursor: 'pointer'
                        }}
                      >
                        + Passage
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
            {selectedType === 'wall' && selectedInternalWall && (() => {
              const wall = selectedInternalWall;
              const floor = floors.find(f => (f.internalWalls || []).some(w => w.id === selectedId));
              if (!floor) return null;
              const length = getWallLength(wall);
              const floorH = getFloorHeight(floor, dimensions);
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <p style={{ margin: 0, fontSize: '12px', color: '#aaa' }}>
                    Internal Wall Length: <strong>{length.toFixed(2)}m</strong>
                  </p>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <label style={{ fontSize: '11px', color: '#aaa' }}>Floor / Wall Height (m):</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0.3"
                      max="5.0"
                      value={floorH}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v) && v >= 0.3 && v <= 5.0) {
                          setFloorHeight(floor.id, v);
                        }
                      }}
                      style={{
                        width: '80px',
                        padding: '5px 6px',
                        backgroundColor: '#121212',
                        border: '1px solid #444',
                        borderRadius: '4px',
                        color: '#fff',
                        fontSize: '11px',
                        textAlign: 'right',
                      }}
                    />
                  </div>
                  {/* Timber Configuration */}
                  <div style={{ borderTop: '1px solid #333', paddingTop: '10px', marginTop: '6px' }}>
                    <h4 style={{ margin: '0 0 8px 0', fontSize: '11px', color: '#ff8c00', textTransform: 'uppercase' }}>Timber & Lining</h4>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '8px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Stud Thick (m)</label>
                        <input
                          type="number"
                          step="0.005"
                          min="0.02"
                          max="0.10"
                          value={wall.timberSize.thickness}
                          onChange={(e) => updateInternalWall(floor.id, wall.id, { timberSize: { ...wall.timberSize, thickness: parseFloat(e.target.value) || 0.04 } })}
                          style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Stud Depth (m)</label>
                        <input
                          type="number"
                          step="0.005"
                          min="0.04"
                          max="0.20"
                          value={wall.timberSize.width}
                          onChange={(e) => updateInternalWall(floor.id, wall.id, { timberSize: { ...wall.timberSize, width: parseFloat(e.target.value) || 0.07 } })}
                          style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                        />
                      </div>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Lining Thickness (m)</label>
                      <input
                        type="number"
                        step="0.002"
                        min="0.00"
                        max="0.05"
                        value={wall.liningThickness}
                        onChange={(e) => updateInternalWall(floor.id, wall.id, { liningThickness: parseFloat(e.target.value) || 0 })}
                        style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                      />
                    </div>
                  </div>

                  {/* Openings / Doors List */}
                  {wall.subObjects.length > 0 && (
                    <div style={{ borderTop: '1px solid #333', paddingTop: '10px', marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <h4 style={{ margin: 0, fontSize: '11px', color: '#ff8c00', textTransform: 'uppercase' }}>
                        Doors & Openings ({wall.subObjects.length})
                      </h4>
                      {wall.subObjects.map((obj, idx) => (
                        <div
                          key={obj.id}
                          onClick={() => selectObject(obj.id, 'subObject')}
                          style={{
                            padding: '6px 8px',
                            backgroundColor: '#161616',
                            border: '1px solid #333',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '8px',
                          }}
                        >
                          <div style={{ fontSize: '11px', color: '#ddd' }}>
                            <strong style={{ textTransform: 'capitalize' }}>{obj.type} {idx + 1}</strong>
                            <span style={{ color: '#888', marginLeft: '6px', fontSize: '10px' }}>
                              pos {obj.position.toFixed(2)}m ({obj.width.toFixed(2)}×{obj.height.toFixed(2)}m)
                            </span>
                          </div>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              removeSubObject(wall.id, obj.id);
                            }}
                            style={{
                              padding: '2px 6px',
                              backgroundColor: '#c62828',
                              color: '#fff',
                              fontSize: '9px',
                              border: 'none',
                              borderRadius: '3px',
                              cursor: 'pointer',
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Add Door */}
                  <div style={{ borderTop: '1px solid #333', paddingTop: '10px', marginTop: '6px', display: 'flex', gap: '8px' }}>
                    <button
                      onClick={() => addSubObject(wall.id, 'door')}
                      style={{
                        flex: 1,
                        padding: '6px',
                        backgroundColor: '#ff8c00',
                        color: '#000',
                        fontWeight: 600,
                        border: 'none',
                        borderRadius: '4px',
                        cursor: 'pointer'
                      }}
                    >
                      + Door
                    </button>
                    <button
                      onClick={() => addSubObject(wall.id, 'opening')}
                      style={{
                        flex: 1,
                        padding: '6px',
                        backgroundColor: '#ff8c00',
                        color: '#000',
                        fontWeight: 600,
                        border: 'none',
                        borderRadius: '4px',
                        cursor: 'pointer'
                      }}
                    >
                      + Opening
                    </button>
                  </div>

                  {/* Delete Wall */}
                  <div style={{ borderTop: '1px solid #333', paddingTop: '10px', marginTop: '6px' }}>
                    <button
                      onClick={() => removeInternalWall(floor.id, wall.id)}
                      style={{
                        width: '100%',
                        padding: '6px',
                        backgroundColor: '#c62828',
                        color: '#fff',
                        fontWeight: 600,
                        border: 'none',
                        borderRadius: '4px',
                        cursor: 'pointer'
                      }}
                    >
                      Delete Partition Wall
                    </button>
                  </div>
                </div>
              );
            })()}

            {selectedType === 'subObject' && selectedSubObj && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Width (m)</label>
                    <input
                      type="number"
                      step="0.05"
                      value={selectedSubObj.width}
                      onChange={(e) => updateSubObject(parentWallIdOfSubObj, selectedSubObj.id, { width: parseFloat(e.target.value) })}
                      style={{
                        width: '100%',
                        padding: '6px',
                        backgroundColor: '#121212',
                        border: '1px solid #333',
                        borderRadius: '4px',
                        color: '#e0e0e0',
                        fontSize: '12px'
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Height (m)</label>
                    <input
                      type="number"
                      step="0.05"
                      value={selectedSubObj.height}
                      onChange={(e) => updateSubObject(parentWallIdOfSubObj, selectedSubObj.id, { height: parseFloat(e.target.value) })}
                      style={{
                        width: '100%',
                        padding: '6px',
                        backgroundColor: '#121212',
                        border: '1px solid #333',
                        borderRadius: '4px',
                        color: '#e0e0e0',
                        fontSize: '12px'
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Position along wall (m)</label>
                  <input
                    type="number"
                    step="0.05"
                    value={selectedSubObj.position}
                    onChange={(e) => updateSubObject(parentWallIdOfSubObj, selectedSubObj.id, { position: parseFloat(e.target.value) })}
                    style={{
                      width: '100%',
                      padding: '6px',
                      backgroundColor: '#121212',
                      border: '1px solid #333',
                      borderRadius: '4px',
                      color: '#e0e0e0',
                      fontSize: '12px'
                    }}
                  />
                </div>

                {selectedSubObj.type !== 'door' && (
                  <div>
                    <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Elevation (m)</label>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      value={selectedSubObj.elevation !== undefined ? selectedSubObj.elevation : (selectedSubObj.type === 'window' ? 0.9 : 0)}
                      onChange={(e) => updateSubObject(parentWallIdOfSubObj, selectedSubObj.id, { elevation: parseFloat(e.target.value) })}
                      style={{
                        width: '100%',
                        padding: '6px',
                        backgroundColor: '#121212',
                        border: '1px solid #333',
                        borderRadius: '4px',
                        color: '#e0e0e0',
                        fontSize: '12px'
                      }}
                    />
                  </div>
                )}

                <button
                  onClick={() => removeSubObject(parentWallIdOfSubObj, selectedSubObj.id)}
                  style={{
                    marginTop: '8px',
                    padding: '6px',
                    backgroundColor: '#c62828',
                    color: '#fff',
                    fontSize: '12px',
                    fontWeight: 600,
                    border: 'none',
                    borderRadius: '4px',
                    cursor: 'pointer'
                  }}
                >
                  Delete Sub-Object
                </button>
              </div>
            )}

            {selectedType === 'roof' && (
              <div style={{ fontSize: '12px', color: '#aaa', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div>Roof Type: <strong style={{ color: '#fff' }}>{roof.type}</strong></div>
                <div>Inclination: <strong style={{ color: '#fff' }}>{roof.inclination}°</strong></div>
                <div>Eave Overhang: <strong style={{ color: '#fff' }}>{roof.overhang}m</strong></div>
                <div>Gable Overhang: <strong style={{ color: '#fff' }}>{getGableOverhang(roof)}m</strong></div>
                <div>Thickness: <strong style={{ color: '#fff' }}>{roof.thickness}m</strong></div>
                <div>Attic Floor: <strong style={{ color: '#fff' }}>{isRoofFloorEnabled(roof) ? 'Enabled' : 'Disabled (Open to Roof)'}</strong></div>
              </div>
            )}

            {selectedType === 'floor' && (() => {
              const isRoofFloor = selectedId === 'floor-roof';
              const floor = isRoofFloor
                ? { id: 'floor-roof', level: floors.length, walls: [], floorOpening: roof.roofOpening }
                : floors.find((f) => f.id === selectedId);
              
              if (!floor) return null;
              const opening = floor.floorOpening;

              const updateOpening = (newOpening: typeof opening | null) => {
                if (isRoofFloor) {
                  if (!newOpening) {
                    setRoofConfig({ roofOpening: undefined });
                  } else {
                    setRoofConfig({
                      roofOpening: clampOpeningRect(newOpening, dimensions.width, dimensions.depth)
                    });
                  }
                } else {
                  setFloorOpening(floor.id, newOpening);
                }
              };

              const floorElev = getFloorBaseElevation(floors, isRoofFloor ? floors.length : floor.level, dimensions, structuralConfig);
              const floorH = getFloorHeight(floor, dimensions);
              const floorJoistH = getFloorJoistHeightAtLevel(
                isRoofFloor ? floors.length : floor.level,
                floors,
                roof,
                structuralConfig
              );

              return (
                <div style={{ fontSize: '12px', color: '#aaa', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div>Selected Floor: <strong style={{ color: '#fff' }}>{isRoofFloor ? 'Attic / Roof Floor' : `Floor ${floor.level}`}</strong></div>
                  <div>Selected Floor Elevation: <strong style={{ color: '#fff' }}>{floorElev.toFixed(2)}m</strong></div>
                  {!isRoofFloor && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <label style={{ fontSize: '11px', color: '#aaa' }}>Floor Height (m):</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0.3"
                        max="5.0"
                        value={floorH}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (Number.isFinite(v) && v >= 0.3 && v <= 5.0) {
                            setFloorHeight(floor.id, v);
                          }
                        }}
                        style={{
                          width: '80px',
                          padding: '5px 6px',
                          backgroundColor: '#121212',
                          border: '1px solid #444',
                          borderRadius: '4px',
                          color: '#fff',
                          fontSize: '11px',
                          textAlign: 'right',
                        }}
                      />
                    </div>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <label style={{ fontSize: '11px', color: '#aaa' }}>Floor Joist Height (m):</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.06"
                      max="0.40"
                      value={floorJoistH}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v) && v >= 0.06 && v <= 0.4) {
                          setFloorJoistHeight(isRoofFloor ? 'floor-roof' : floor.id, v);
                        }
                      }}
                      style={{
                        width: '80px',
                        padding: '5px 6px',
                        backgroundColor: '#121212',
                        border: '1px solid #444',
                        borderRadius: '4px',
                        color: '#fff',
                        fontSize: '11px',
                        textAlign: 'right',
                      }}
                    />
                  </div>
                  {!isRoofFloor && <div>Walls count: <strong style={{ color: '#fff' }}>{floor.walls.length}</strong></div>}
                  
                  <div style={{ borderTop: '1px solid #333', paddingTop: '10px', marginTop: '4px' }}>
                    <h4 style={{ margin: '0 0 8px 0', fontSize: '12px', color: '#ff8c00', textTransform: 'uppercase' }}>
                      {isRoofFloor ? 'Attic Hatch / Opening' : 'Floor Opening (Stairwell)'}
                    </h4>
                    
                    {!opening ? (
                      <button
                        onClick={() => updateOpening({ x: 0, z: 0, width: 1.0, depth: 1.5 })}
                        style={{
                          width: '100%',
                          padding: '6px',
                          backgroundColor: '#ff8c00',
                          color: '#000',
                          fontSize: '11px',
                          fontWeight: 600,
                          border: 'none',
                          borderRadius: '4px',
                          cursor: 'pointer'
                        }}
                      >
                        + Add Opening
                      </button>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                          <div>
                            <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Width (m)</label>
                            <input
                              type="number"
                              step="0.05"
                              value={opening.width}
                              onChange={(e) => updateOpening({ ...opening, width: parseFloat(e.target.value) })}
                              style={{
                                width: '100%',
                                padding: '5px',
                                backgroundColor: '#121212',
                                border: '1px solid #333',
                                borderRadius: '4px',
                                color: '#e0e0e0',
                                fontSize: '11px'
                              }}
                            />
                          </div>
                          <div>
                            <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Depth (m)</label>
                            <input
                              type="number"
                              step="0.05"
                              value={opening.depth}
                              onChange={(e) => updateOpening({ ...opening, depth: parseFloat(e.target.value) })}
                              style={{
                                width: '100%',
                                padding: '5px',
                                backgroundColor: '#121212',
                                border: '1px solid #333',
                                borderRadius: '4px',
                                color: '#e0e0e0',
                                fontSize: '11px'
                              }}
                            />
                          </div>
                        </div>
                        
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                          <div>
                            <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Position X (m)</label>
                            <input
                              type="number"
                              step="0.05"
                              value={opening.x}
                              onChange={(e) => updateOpening({ ...opening, x: parseFloat(e.target.value) })}
                              style={{
                                width: '100%',
                                padding: '5px',
                                backgroundColor: '#121212',
                                border: '1px solid #333',
                                borderRadius: '4px',
                                color: '#e0e0e0',
                                fontSize: '11px'
                              }}
                            />
                          </div>
                          <div>
                            <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Position Z (m)</label>
                            <input
                              type="number"
                              step="0.05"
                              value={opening.z}
                              onChange={(e) => updateOpening({ ...opening, z: parseFloat(e.target.value) })}
                              style={{
                                width: '100%',
                                padding: '5px',
                                backgroundColor: '#121212',
                                border: '1px solid #333',
                                borderRadius: '4px',
                                color: '#e0e0e0',
                                fontSize: '11px'
                              }}
                            />
                          </div>
                        </div>
                        
                        <button
                          onClick={() => updateOpening(null)}
                          style={{
                            marginTop: '4px',
                            padding: '5px',
                            backgroundColor: '#c62828',
                            color: '#fff',
                            fontSize: '11px',
                            fontWeight: 600,
                            border: 'none',
                            borderRadius: '4px',
                            cursor: 'pointer'
                          }}
                        >
                          Remove Opening
                        </button>
                      </div>
                    )}
                  {/* Partition Walls Editor */}
                  {!isRoofFloor && (
                    <div style={{ borderTop: '1px solid #333', paddingTop: '10px', marginTop: '10px' }}>
                      <h4 style={{ margin: '0 0 8px 0', fontSize: '12px', color: '#ff8c00', textTransform: 'uppercase' }}>
                        Internal Partition Walls
                      </h4>
                      
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '8px' }}>
                        {(floor.internalWalls || []).map((w, idx) => {
                          const wLen = Math.sqrt(
                            Math.pow(w.end[0] - w.start[0], 2) +
                            Math.pow(w.end[1] - w.start[1], 2)
                          );
                          return (
                            <div
                              key={w.id}
                              onClick={() => selectObject(w.id, 'wall')}
                              style={{
                                padding: '8px',
                                backgroundColor: '#1f1f1f',
                                border: `1px solid ${selectedId === w.id ? '#ff8c00' : '#333'}`,
                                borderRadius: '4px',
                                cursor: 'pointer',
                                display: 'flex',
                                justifySelf: 'stretch',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                width: '100%',
                                boxSizing: 'border-box'
                              }}
                            >
                              <div style={{ flex: 1, minWidth: 0, marginRight: '8px' }}>
                                <div style={{ color: '#fff', fontSize: '11px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  Partition Wall {idx + 1}
                                </div>
                                <div style={{ fontSize: '9px', color: '#888' }}>
                                  Length: {wLen.toFixed(2)}m | ({w.subObjects.length} doors)
                                </div>
                              </div>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removeInternalWall(floor.id, w.id);
                                }}
                                style={{
                                  padding: '2px 6px',
                                  backgroundColor: '#c62828',
                                  color: '#fff',
                                  fontSize: '9px',
                                  border: 'none',
                                  borderRadius: '3px',
                                  cursor: 'pointer',
                                  flexShrink: 0
                                }}
                              >
                                Delete
                              </button>
                            </div>
                          );
                        })}
                      </div>

                      <button
                        onClick={() => addInternalWall(floor.id)}
                        style={{
                          width: '100%',
                          padding: '6px',
                          backgroundColor: '#ff8c00',
                          color: '#000',
                          fontSize: '11px',
                          fontWeight: 600,
                          border: 'none',
                          borderRadius: '4px',
                          cursor: 'pointer'
                        }}
                      >
                        + Add Partition Wall
                      </button>
                    </div>
                  )}
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </section>

      {/* Roof Config (Visible inside Selection Editor Tab only if roof is selected) */}
      {selectedType === 'roof' && (
        <section style={{
          backgroundColor: '#1e1e1e',
          padding: '16px',
          borderRadius: '8px',
          border: '1px solid #333'
        }}>
          <h3 style={{ margin: '0 0 12px 0', fontSize: '13px', textTransform: 'uppercase', color: '#ff8c00', letterSpacing: '0.05em' }}>Roof Config</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '11px', color: '#888', marginBottom: '4px' }}>Roof Type</label>
              <select
                value={roof.type || 'saddle'}
                onChange={(e) => handleRoofChange('type', e.target.value as RoofConfig['type'])}
                style={{
                  width: '100%',
                  padding: '8px',
                  backgroundColor: '#1a1a1a',
                  border: '1px solid #444',
                  borderRadius: '6px',
                  color: '#e0e0e0',
                  fontSize: '12px'
                }}
              >
                <option value="saddle">Saddle Roof</option>
                <option value="flat">Flat Roof</option>
              </select>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', color: '#ccc', cursor: 'pointer', padding: '4px 0' }}>
              <input
                type="checkbox"
                checked={isRoofFloorEnabled(roof)}
                onChange={(e) => handleRoofChange('hasRoofFloor', e.target.checked)}
                style={{ cursor: 'pointer' }}
              />
              Include Attic / Ceiling Floor (uncheck so studs reach roof)
            </label>
            <div>
              <label style={{ display: 'block', fontSize: '11px', color: '#888', marginBottom: '4px' }}>Inclination (°)</label>
              <input
                type="number"
                min="5"
                max="60"
                value={roof.inclination}
                onChange={(e) => handleRoofChange('inclination', parseInt(e.target.value) || 0)}
                style={{
                  width: '100%',
                  padding: '8px',
                  backgroundColor: '#1a1a1a',
                  border: '1px solid #444',
                  borderRadius: '6px',
                  color: '#e0e0e0',
                  fontSize: '12px'
                }}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11px', color: '#888', marginBottom: '4px' }}>Eave Overhang (m)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  max="1.0"
                  value={roof.overhang}
                  onChange={(e) => handleRoofChange('overhang', Math.max(0, parseFloat(e.target.value) || 0))}
                  style={{
                    width: '100%',
                    padding: '8px',
                    backgroundColor: '#1a1a1a',
                    border: '1px solid #444',
                    borderRadius: '6px',
                    color: '#e0e0e0',
                    fontSize: '12px'
                  }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11px', color: '#888', marginBottom: '4px' }}>Gable Overhang (m)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  max="1.0"
                  value={getGableOverhang(roof)}
                  onChange={(e) => handleRoofChange('gableOverhang', Math.max(0, parseFloat(e.target.value) || 0))}
                  style={{
                    width: '100%',
                    padding: '8px',
                    backgroundColor: '#1a1a1a',
                    border: '1px solid #444',
                    borderRadius: '6px',
                    color: '#e0e0e0',
                    fontSize: '12px'
                  }}
                />
              </div>
            </div>
            {roof.type === 'saddle' ? (
              <>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', color: '#888', marginBottom: '4px' }}>Saddle Framing Style</label>
                  <select
                    value={roof.saddleStyle || 'collar_tie'}
                    onChange={(e) => handleRoofChange('saddleStyle', e.target.value as SaddleRoofStyle)}
                    style={{
                      width: '100%',
                      padding: '8px',
                      backgroundColor: '#1a1a1a',
                      border: '1px solid #444',
                      borderRadius: '6px',
                      color: '#e0e0e0',
                      fontSize: '12px'
                    }}
                  >
                    <option value="collar_tie">Joist / Collar Tie</option>
                    <option value="attic">Attic (2 Vertical Studs + Joist Above)</option>
                    <option value="sturdy_attic">Sturdy Attic (Attic + Diagonal Supports)</option>
                  </select>
                </div>

                {(() => {
                  const wallThickness = getOuterWallThickness(wallLayers);
                  const halfGableWidth = dimensions.width / 2 + wallThickness * 0.5;
                  const angleRad = (roof.inclination * Math.PI) / 180;
                  const spec = computeCollarTieSpec(
                    halfGableWidth,
                    angleRad,
                    roof.collarTieHeight ?? DEFAULT_COLLAR_TIE_HEIGHT
                  );
                  const maxH = spec ? Number(spec.maxValidHeight.toFixed(2)) : 0;
                  const isAttic = roof.saddleStyle === 'attic' || roof.saddleStyle === 'sturdy_attic';
                  const ratio = roof.atticWidthRatio ?? DEFAULT_ATTIC_WIDTH_RATIO;
                  const innerRoomW = (halfGableWidth * ratio * 2).toFixed(2);
                  return (
                    <div style={{ display: 'grid', gridTemplateColumns: isAttic ? '1fr 1fr' : '1fr', gap: '8px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', color: '#888', marginBottom: '4px' }}>
                          {isAttic ? 'Ceiling Joist H (m)' : 'Collar Tie H (m)'}{spec ? ` (max ${maxH})` : ' (pitch too low)'}
                        </label>
                        <input
                          type="number"
                          step="0.05"
                          min="0.05"
                          max={spec ? maxH : 2.0}
                          disabled={!spec}
                          value={roof.collarTieHeight ?? DEFAULT_COLLAR_TIE_HEIGHT}
                          onChange={(e) =>
                            handleRoofChange('collarTieHeight', Math.max(0.05, parseFloat(e.target.value) || 0.05))
                          }
                          style={{
                            width: '100%',
                            padding: '8px',
                            backgroundColor: '#1a1a1a',
                            border: '1px solid #444',
                            borderRadius: '6px',
                            color: '#e0e0e0',
                            fontSize: '12px',
                            opacity: spec ? 1 : 0.5,
                          }}
                        />
                      </div>
                      {isAttic && (
                        <div>
                          <label style={{ display: 'block', fontSize: '11px', color: '#888', marginBottom: '4px' }}>
                            Attic Width % ({innerRoomW}m)
                          </label>
                          <input
                            type="number"
                            step="5"
                            min="25"
                            max="75"
                            value={Math.round(ratio * 100)}
                            onChange={(e) => {
                              const pct = Math.max(25, Math.min(75, parseInt(e.target.value) || 50));
                              handleRoofChange('atticWidthRatio', pct / 100);
                            }}
                            style={{
                              width: '100%',
                              padding: '8px',
                              backgroundColor: '#1a1a1a',
                              border: '1px solid #444',
                              borderRadius: '6px',
                              color: '#e0e0e0',
                              fontSize: '12px',
                            }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })()}
              </>
            ) : (
              <>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', color: '#888', marginBottom: '4px' }}>Flat Roof Framing Style</label>
                  <select
                    value={roof.flatStyle || 'empty'}
                    onChange={(e) => handleRoofChange('flatStyle', e.target.value as FlatRoofStyle)}
                    style={{
                      width: '100%',
                      padding: '8px',
                      backgroundColor: '#1a1a1a',
                      border: '1px solid #444',
                      borderRadius: '6px',
                      color: '#e0e0e0',
                      fontSize: '12px'
                    }}
                  >
                    <option value="empty">Empty (Rafters Only)</option>
                    <option value="monopitch">Monopitch Truss (Studs + Diagonals)</option>
                  </select>
                </div>

                {roof.flatStyle === 'monopitch' && (
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', color: '#888', marginBottom: '4px' }}>
                      Vertical Web Studs (1–8)
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      max="8"
                      value={roof.monopitchStudCount ?? DEFAULT_MONOPITCH_STUD_COUNT}
                      onChange={(e) => {
                        const count = Math.max(1, Math.min(8, parseInt(e.target.value) || DEFAULT_MONOPITCH_STUD_COUNT));
                        handleRoofChange('monopitchStudCount', count);
                      }}
                      style={{
                        width: '100%',
                        padding: '8px',
                        backgroundColor: '#1a1a1a',
                        border: '1px solid #444',
                        borderRadius: '6px',
                        color: '#e0e0e0',
                        fontSize: '12px',
                      }}
                    />
                  </div>
                )}
              </>
            )}

            {/* Top Cover Material & Dimensions */}
            <div style={{ borderTop: '1px solid #333', paddingTop: '12px', marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <h4 style={{ margin: '0 0 4px 0', fontSize: '11px', color: '#ff8c00', textTransform: 'uppercase' }}>Top Cover (Roof Material)</h4>
              <div>
                <label style={{ display: 'block', fontSize: '11px', color: '#888', marginBottom: '4px' }}>Material</label>
                <select
                  value={topCover.material || 'shingles'}
                  onChange={(e) => {
                    const material = e.target.value as TopCoverConfig['material'];
                    if (material === 'shingles') {
                      setTopCoverConfig({ material, width: 1.0, height: 0.33, visibleWidth: 1.0, visibleHeight: 0.145 });
                    } else if (material === 'tiles') {
                      setTopCoverConfig({ material, width: 0.33, height: 0.42, visibleWidth: 0.30, visibleHeight: 0.34 });
                    } else if (material === 'plates') {
                      setTopCoverConfig({ material, width: 1.0, height: 2.0, visibleWidth: 0.95, visibleHeight: 1.85 });
                    }
                  }}
                  style={{
                    width: '100%',
                    padding: '8px',
                    backgroundColor: '#1a1a1a',
                    border: '1px solid #444',
                    borderRadius: '6px',
                    color: '#e0e0e0',
                    fontSize: '12px'
                  }}
                >
                  <option value="shingles">Asphalt Shingles</option>
                  <option value="tiles">Concrete Tiles</option>
                  <option value="plates">Aluminum Plates</option>
                </select>
              </div>

              {/* Material Dimensions */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Total Width (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.05"
                    value={topCover.width}
                    onChange={(e) => setTopCoverConfig({ width: parseFloat(e.target.value) || 0.05 })}
                    style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Total Height (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.05"
                    value={topCover.height}
                    onChange={(e) => setTopCoverConfig({ height: parseFloat(e.target.value) || 0.05 })}
                    style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Exposure W (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.05"
                    value={topCover.visibleWidth}
                    onChange={(e) => setTopCoverConfig({ visibleWidth: parseFloat(e.target.value) || 0.05 })}
                    style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Exposure H (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.05"
                    value={topCover.visibleHeight}
                    onChange={(e) => setTopCoverConfig({ visibleHeight: parseFloat(e.target.value) || 0.05 })}
                    style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                  />
                </div>
              </div>
            </div>

            {/* Roof Sheeting Configuration */}
            <div style={{ borderTop: '1px solid #333', paddingTop: '12px', marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <h4 style={{ margin: '0 0 4px 0', fontSize: '11px', color: '#ff8c00', textTransform: 'uppercase' }}>Roof Sheeting Underneath</h4>
              <div>
                <label style={{ display: 'block', fontSize: '11px', color: '#888', marginBottom: '4px' }}>Sheeting Material</label>
                <select
                  value={topCover.sheetingMaterial || 'osb_1250'}
                  onChange={(e) => setTopCoverConfig({ sheetingMaterial: e.target.value as TopCoverConfig['sheetingMaterial'] })}
                  style={{
                    width: '100%',
                    padding: '8px',
                    backgroundColor: '#1a1a1a',
                    border: '1px solid #444',
                    borderRadius: '6px',
                    color: '#e0e0e0',
                    fontSize: '12px'
                  }}
                >
                  <option value="osb_1250">OSB Board (2500x1250mm)</option>
                  <option value="osb_625">OSB Board (2500x625mm)</option>
                  <option value="plywood">Construction Plywood (2440x1220mm)</option>
                  <option value="none">None (Open rafters / battens only)</option>
                </select>
              </div>
              {topCover.sheetingMaterial !== 'none' && (
                <div>
                  <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Sheeting Thickness (m)</label>
                  <input
                    type="number"
                    step="0.001"
                    min="0.008"
                    max="0.04"
                    value={topCover.sheetingThickness}
                    onChange={(e) => setTopCoverConfig({ sheetingThickness: parseFloat(e.target.value) || 0.015 })}
                    style={{
                      width: '100%',
                      padding: '6px',
                      backgroundColor: '#121212',
                      border: '1px solid #333',
                      borderRadius: '4px',
                      color: '#e0e0e0',
                      fontSize: '11px'
                    }}
                  />
                </div>
              )}
            </div>

            {/* Roof Covers Configuration (Soffit, Fascia, Gable) */}
            <div style={{ borderTop: '1px solid #333', paddingTop: '12px', marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <h4 style={{ margin: '0 0 4px 0', fontSize: '11px', color: '#ff8c00', textTransform: 'uppercase' }}>Roof Soffit & Trims</h4>
              
              {/* Soffit */}
              <div style={{ borderBottom: '1px solid #222', paddingBottom: '8px' }}>
                <label style={{ display: 'block', fontSize: '11px', color: '#eee', fontWeight: 600, marginBottom: '4px' }}>Overhang Soffit (Bottom Cover)</label>
                <select
                  value={roofCovers.soffitMaterial}
                  onChange={(e) => setRoofCoversConfig({ soffitMaterial: e.target.value as RoofCoversConfig['soffitMaterial'] })}
                  style={{ width: '100%', padding: '8px', backgroundColor: '#1a1a1a', border: '1px solid #444', borderRadius: '6px', color: '#e0e0e0', fontSize: '12px', marginBottom: '6px' }}
                >
                  <option value="decking">Classic Wooden Decking</option>
                  <option value="plasterboard">Plasterboard / Gypsum Board</option>
                  <option value="none">None (Open Eaves)</option>
                </select>
                {roofCovers.soffitMaterial !== 'none' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Thickness (m)</label>
                      <input
                        type="number"
                        step="0.001"
                        min="0.005"
                        value={roofCovers.soffitThickness}
                        onChange={(e) => setRoofCoversConfig({ soffitThickness: parseFloat(e.target.value) || 0.015 })}
                        style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Board Width (m)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.05"
                        value={roofCovers.soffitWidth}
                        onChange={(e) => setRoofCoversConfig({ soffitWidth: parseFloat(e.target.value) || 0.12 })}
                        style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Fascia */}
              <div style={{ borderBottom: '1px solid #222', paddingBottom: '8px' }}>
                <label style={{ display: 'block', fontSize: '11px', color: '#eee', fontWeight: 600, marginBottom: '4px' }}>Eaves Fascia Board</label>
                <select
                  value={roofCovers.fasciaMaterial}
                  onChange={(e) => setRoofCoversConfig({ fasciaMaterial: e.target.value as RoofCoversConfig['fasciaMaterial'] })}
                  style={{ width: '100%', padding: '8px', backgroundColor: '#1a1a1a', border: '1px solid #444', borderRadius: '6px', color: '#e0e0e0', fontSize: '12px', marginBottom: '6px' }}
                >
                  <option value="wood_board">Wooden Board</option>
                  <option value="none">None</option>
                </select>
                {roofCovers.fasciaMaterial !== 'none' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Thickness (m)</label>
                      <input
                        type="number"
                        step="0.001"
                        min="0.01"
                        value={roofCovers.fasciaThickness}
                        onChange={(e) => setRoofCoversConfig({ fasciaThickness: parseFloat(e.target.value) || 0.02 })}
                        style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Board Height (m)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.05"
                        value={roofCovers.fasciaHeight}
                        onChange={(e) => setRoofCoversConfig({ fasciaHeight: parseFloat(e.target.value) || 0.18 })}
                        style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Gable Board */}
              <div style={{ borderBottom: '1px solid #222', paddingBottom: '8px' }}>
                <label style={{ display: 'block', fontSize: '11px', color: '#eee', fontWeight: 600, marginBottom: '4px' }}>Gable Wind Board</label>
                <select
                  value={roofCovers.gableMaterial}
                  onChange={(e) => setRoofCoversConfig({ gableMaterial: e.target.value as RoofCoversConfig['gableMaterial'] })}
                  style={{ width: '100%', padding: '8px', backgroundColor: '#1a1a1a', border: '1px solid #444', borderRadius: '6px', color: '#e0e0e0', fontSize: '12px', marginBottom: '6px' }}
                >
                  <option value="wood_board">Wooden Board</option>
                  <option value="none">None</option>
                </select>
                {roofCovers.gableMaterial !== 'none' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Thickness (m)</label>
                      <input
                        type="number"
                        step="0.001"
                        min="0.01"
                        value={roofCovers.gableThickness}
                        onChange={(e) => setRoofCoversConfig({ gableThickness: parseFloat(e.target.value) || 0.02 })}
                        style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Board Height (m)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.05"
                        value={roofCovers.gableHeight}
                        onChange={(e) => setRoofCoversConfig({ gableHeight: parseFloat(e.target.value) || 0.18 })}
                        style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Roof Flashing (with overlap) */}
              <div style={{ borderBottom: '1px solid #222', paddingBottom: '8px' }}>
                <label style={{ display: 'block', fontSize: '11px', color: '#eee', fontWeight: 600, marginBottom: '4px' }}>
                  Roof Flashing (Drip Edge &amp; Gable Trim)
                </label>
                <select
                  value={roofCovers.flashingMaterial}
                  onChange={(e) =>
                    setRoofCoversConfig({
                      flashingMaterial: e.target.value as RoofCoversConfig['flashingMaterial'],
                    })
                  }
                  style={{ width: '100%', padding: '8px', backgroundColor: '#1a1a1a', border: '1px solid #444', borderRadius: '6px', color: '#e0e0e0', fontSize: '12px', marginBottom: '6px' }}
                >
                  <option value="none">None (Disabled)</option>
                  <option value="steel">Coated / Galvanized Steel</option>
                  <option value="aluminum">Aluminum Sheet Metal</option>
                  <option value="copper">Copper Sheet Metal</option>
                </select>
                {roofCovers.flashingMaterial !== 'none' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Piece Len (m)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0.5"
                        max="6.0"
                        value={roofCovers.flashingPieceLength}
                        onChange={(e) =>
                          setRoofCoversConfig({
                            flashingPieceLength: Math.max(0.5, parseFloat(e.target.value) || 2.0),
                          })
                        }
                        style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Overlap (m)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max={Math.max(0.1, roofCovers.flashingPieceLength * 0.5)}
                        value={roofCovers.flashingOverlap}
                        onChange={(e) => {
                          const parsed = parseFloat(e.target.value);
                          setRoofCoversConfig({
                            flashingOverlap: Number.isNaN(parsed)
                              ? 0.1
                              : Math.max(0, Math.min(parsed, roofCovers.flashingPieceLength * 0.5)),
                          });
                        }}
                        style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Width (m)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.05"
                        max="0.30"
                        value={roofCovers.flashingWidth}
                        onChange={(e) =>
                          setRoofCoversConfig({
                            flashingWidth: Math.max(0.05, parseFloat(e.target.value) || 0.12),
                          })
                        }
                        style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Rain Gutters & Downspouts */}
              <div>
                <label style={{ display: 'block', fontSize: '11px', color: '#eee', fontWeight: 600, marginBottom: '4px' }}>
                  Rain Gutters &amp; Downspouts
                </label>
                <select
                  value={roofCovers.gutterMaterial}
                  onChange={(e) =>
                    setRoofCoversConfig({
                      gutterMaterial: e.target.value as RoofCoversConfig['gutterMaterial'],
                    })
                  }
                  style={{ width: '100%', padding: '8px', backgroundColor: '#1a1a1a', border: '1px solid #444', borderRadius: '6px', color: '#e0e0e0', fontSize: '12px', marginBottom: '6px' }}
                >
                  <option value="none">None (Disabled)</option>
                  <option value="pvc">PVC Rain Gutter System</option>
                  <option value="steel">Coated / Galvanized Steel</option>
                  <option value="aluminum">Aluminum Rain Gutter System</option>
                  <option value="copper">Copper Rain Gutter System</option>
                </select>
                {roofCovers.gutterMaterial !== 'none' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Gutter Ø (m)</label>
                      <input
                        type="number"
                        step="0.005"
                        min="0.08"
                        max="0.20"
                        value={roofCovers.gutterDiameter}
                        onChange={(e) =>
                          setRoofCoversConfig({
                            gutterDiameter: Math.max(0.08, parseFloat(e.target.value) || 0.125),
                          })
                        }
                        style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Section (m)</label>
                      <input
                        type="number"
                        step="0.5"
                        min="1.0"
                        max="6.0"
                        value={roofCovers.gutterSectionLength}
                        onChange={(e) =>
                          setRoofCoversConfig({
                            gutterSectionLength: Math.max(1.0, parseFloat(e.target.value) || 3.0),
                          })
                        }
                        style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10px', color: '#888', marginBottom: '2px' }}>Pipe Ø (m)</label>
                      <input
                        type="number"
                        step="0.005"
                        min="0.05"
                        max="0.15"
                        value={roofCovers.downspoutDiameter}
                        onChange={(e) =>
                          setRoofCoversConfig({
                            downspoutDiameter: Math.max(0.05, parseFloat(e.target.value) || 0.08),
                          })
                        }
                        style={{ width: '100%', padding: '6px', backgroundColor: '#121212', border: '1px solid #333', borderRadius: '4px', color: '#e0e0e0', fontSize: '11px' }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Global Reset */}
      <button
        onClick={resetProject}
        style={{
          padding: '8px',
          backgroundColor: 'transparent',
          border: '1px solid #555',
          borderRadius: '6px',
          color: '#888',
          cursor: 'pointer',
          fontSize: '12px',
          fontWeight: 500,
          marginTop: '20px'
        }}
      >
        Reset Project
      </button>
    </div>
  );
}

import { useState, useEffect } from 'react';
import { ProjectState } from '../../../types';
import { FramingMember } from '../../../utils/framingEngine';
import {
  computeRoofCutSummary,
  generateRoofCrossSectionSVG,
  generateRoofPlanSVG,
} from './roofDrawingUtils';
import { generateFloorFramePlanSVG } from './floorDrawingUtils';
import { getFloorJoistHeightAtLevel, isRoofFloorEnabled } from '../../../utils/wallGeometry';

interface RoofDrawingProps {
  state: ProjectState;
  roofMembers: FramingMember[];
  roofFloorMembers?: FramingMember[];
  getCutIdentifier: (nominal: string, length: number) => string;
}

export default function RoofDrawing({ state, roofMembers, roofFloorMembers = [], getCutIdentifier }: RoofDrawingProps) {
  const [view, setView] = useState<'section' | 'roofPlan' | 'roofFloor'>('section');
  const [isMaximized, setIsMaximized] = useState(false);

  const hasRoofFloor = isRoofFloorEnabled(state.roof) && roofFloorMembers.length > 0;
  const activeView = view === 'roofFloor' && !hasRoofFloor ? 'roofPlan' : view;

  useEffect(() => {
    if (!isMaximized) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMaximized(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMaximized]);

  const summary = computeRoofCutSummary(state, roofMembers);
  const { rafter, diagonals } = summary;

  const downloadSVG = (svgId: string, filename: string) => {
    const svgElement = document.getElementById(svgId);
    if (!svgElement) return;
    const serializer = new XMLSerializer();
    let source = serializer.serializeToString(svgElement);
    if (!source.match(/^<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)) {
      source = source.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const downloadPNG = (svgId: string, filename: string) => {
    const svgElement = document.getElementById(svgId);
    if (!svgElement) return;
    const serializer = new XMLSerializer();
    let source = serializer.serializeToString(svgElement);
    if (!source.match(/^<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)) {
      source = source.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    const svgBlob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const URLObj = window.URL || window.webkitURL || window;
    const blobURL = URLObj.createObjectURL(svgBlob);

    const image = new Image();
    image.onload = () => {
      const vb = svgElement.getAttribute('viewBox')?.split(' ').map(Number);
      const vbW = vb && vb[2] > 0 ? vb[2] : 6;
      const vbH = vb && vb[3] > 0 ? vb[3] : 4;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vbW * 300);
      canvas.height = Math.round(vbH * 300);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#151515';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const link = document.createElement('a');
        link.href = canvas.toDataURL('image/png');
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
      URLObj.revokeObjectURL(blobURL);
    };
    image.src = blobURL;
  };

  const roofFloorJoistH = getFloorJoistHeightAtLevel(
    state.floors.length,
    state.floors,
    state.roof,
    state.structuralConfig
  );

  const buildSvg = (targetView: 'section' | 'roofPlan' | 'roofFloor', svgId: string) => {
    if (targetView === 'section') {
      return generateRoofCrossSectionSVG(state, roofMembers, getCutIdentifier, false, svgId);
    }
    if (targetView === 'roofFloor') {
      return generateFloorFramePlanSVG(
        state,
        roofFloorMembers,
        state.roof.roofOpening,
        roofFloorJoistH,
        getCutIdentifier,
        false,
        svgId
      );
    }
    return generateRoofPlanSVG(state, roofMembers, false, svgId);
  };

  const inlineSvgId = `roof-inline-svg-${activeView}`;
  const modalSvgId = `roof-modal-svg-${activeView}`;

  const renderSvgBox = (isModal: boolean) => {
    const idToUse = isModal ? modalSvgId : inlineSvgId;
    const svgStr = buildSvg(activeView, idToUse);
    return (
      <div
        onClick={isModal ? undefined : () => setIsMaximized(true)}
        style={{ cursor: isModal ? 'default' : 'zoom-in', width: '100%' }}
        dangerouslySetInnerHTML={{ __html: svgStr }}
      />
    );
  };

  const tabBtnStyle = (active: boolean) => ({
    flex: 1,
    padding: '4px 6px',
    backgroundColor: active ? '#ff8c00' : '#1f1f1f',
    color: active ? '#000' : '#bbb',
    border: '1px solid #333',
    borderRadius: '4px',
    fontSize: '10px',
    fontWeight: 700,
    cursor: 'pointer',
  });

  return (
    <div
      style={{
        marginBottom: '10px',
        backgroundColor: '#111',
        border: '1px solid #333',
        borderRadius: '6px',
        padding: '8px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: '10px', color: '#ff8c00', fontWeight: 600, textTransform: 'uppercase' }}>
          Roof Construction Drawing
        </span>
        <span style={{ fontSize: '9px', color: '#888' }}>Click to enlarge / download</span>
      </div>

      <div style={{ display: 'flex', gap: '6px' }}>
        <button onClick={() => setView('section')} style={tabBtnStyle(activeView === 'section')}>
          Cross-Section
        </button>
        <button onClick={() => setView('roofPlan')} style={tabBtnStyle(activeView === 'roofPlan')}>
          Roof (Top-Down)
        </button>
        {hasRoofFloor && (
          <button onClick={() => setView('roofFloor')} style={tabBtnStyle(activeView === 'roofFloor')}>
            Roof Floor Frame
          </button>
        )}
      </div>

      {renderSvgBox(false)}

      {/* Carpentry Cut Angles & Measurable Edge Lengths */}
      <div
        style={{
          backgroundColor: '#181818',
          border: '1px solid #2c2c2c',
          borderRadius: '4px',
          padding: '8px',
          fontSize: '10px',
          color: '#ccc',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
        }}
      >
        <div style={{ color: '#4fc3f7', fontWeight: 700, textTransform: 'uppercase', fontSize: '10px' }}>
          Cut Angles & Measurable Side Lengths
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 10px' }}>
          <div>Rafter top & bottom edge: <strong style={{ color: '#fff' }}>{rafter.edgeLength.toFixed(3)}m</strong></div>
          <div>Tip-to-tip stock board: <strong style={{ color: '#ff8c00' }}>{rafter.stockLength.toFixed(3)}m</strong></div>
          <div>Plumb cut miter angle: <strong style={{ color: '#4fc3f7' }}>{rafter.plumbMitreDeg.toFixed(1)}°</strong> (bevel {rafter.plumbCornerDeg.toFixed(1)}°)</div>
          <div>Plumb cut setback: <strong style={{ color: '#fff' }}>{(rafter.plumbSetback * 100).toFixed(1)} cm</strong></div>
          <div>Plumb cut face length: <strong style={{ color: '#fff' }}>{(rafter.plumbFaceLength * 100).toFixed(1)} cm</strong></div>
          <div>Eave tip to wall mark: <strong style={{ color: '#fff' }}>{rafter.eaveToWallEdge.toFixed(3)}m</strong></div>
        </div>

        {diagonals.length > 0 && (
          <div style={{ borderTop: '1px solid #2c2c2c', paddingTop: '6px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ color: '#ff8c00', fontWeight: 700, fontSize: '10px' }}>Miter-Cut Diagonal Braces</div>
            {diagonals.map((d, i) => (
              <div key={i} style={{ backgroundColor: '#121212', padding: '5px 6px', borderRadius: '3px', border: '1px solid #262626' }}>
                <div style={{ fontWeight: 700, color: '#eee' }}>
                  {d.label} ({d.count}× • {Math.round(d.thickness * 1000)}×{Math.round(d.width * 1000)}mm)
                </div>
                <div style={{ color: '#bbb', marginTop: '2px' }}>
                  Stock: <strong style={{ color: '#ff8c00' }}>{d.stockLength.toFixed(3)}m</strong>
                  {' • '}Top edge: <strong style={{ color: '#fff' }}>{d.topEdgeLength.toFixed(3)}m</strong>
                  {' • '}Bottom edge: <strong style={{ color: '#fff' }}>{d.bottomEdgeLength.toFixed(3)}m</strong>
                </div>
                <div style={{ color: '#4fc3f7', marginTop: '2px' }}>
                  Cuts (from 90°): Stud <strong>{d.studCutMitreDeg.toFixed(1)}°</strong>
                  {' | '}{d.topCutLabel} <strong>{d.topCutMitreDeg.toFixed(1)}°</strong>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {isMaximized && (
        <div
          onClick={() => setIsMaximized(false)}
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            width: '100vw',
            height: '100vh',
            backgroundColor: 'rgba(0, 0, 0, 0.85)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 1000,
            cursor: 'zoom-out',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: '#1e1e1e',
              border: '1px solid #ff8c00',
              borderRadius: '12px',
              padding: '24px',
              width: '92%',
              maxWidth: '900px',
              boxShadow: '0 10px 40px rgba(0,0,0,0.6)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              cursor: 'default',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
              <h3 style={{ margin: 0, color: '#ff8c00', fontSize: '14px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Roof Construction Plan ({activeView === 'section' ? 'Cross-Section & Rafter Cut' : activeView === 'roofFloor' ? 'Roof Floor Frame (Top-Down)' : 'Roof (Top-Down)'})
              </h3>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  onClick={() => downloadSVG(modalSvgId, `roof-${activeView}.svg`)}
                  style={{
                    padding: '6px 12px',
                    backgroundColor: '#ff8c00',
                    color: '#000',
                    border: 'none',
                    borderRadius: '6px',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Download SVG
                </button>
                <button
                  onClick={() => downloadPNG(modalSvgId, `roof-${activeView}.png`)}
                  style={{
                    padding: '6px 12px',
                    backgroundColor: '#ff8c00',
                    color: '#000',
                    border: 'none',
                    borderRadius: '6px',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Download PNG
                </button>
                <button
                  onClick={() => setIsMaximized(false)}
                  style={{
                    padding: '6px 12px',
                    backgroundColor: '#444',
                    color: '#eee',
                    border: 'none',
                    borderRadius: '6px',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Close
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', maxWidth: '480px' }}>
              <button onClick={() => setView('section')} style={tabBtnStyle(activeView === 'section')}>
                Cross-Section
              </button>
              <button onClick={() => setView('roofPlan')} style={tabBtnStyle(activeView === 'roofPlan')}>
                Roof (Top-Down)
              </button>
              {hasRoofFloor && (
                <button onClick={() => setView('roofFloor')} style={tabBtnStyle(activeView === 'roofFloor')}>
                  Roof Floor Frame
                </button>
              )}
            </div>

            <div style={{ backgroundColor: '#151515', borderRadius: '8px', padding: '16px', border: '1px solid #333' }}>
              {renderSvgBox(true)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { useState, useEffect } from 'react';
import { ProjectState } from '../../../types';
import { FramingMember } from '../../../utils/framingEngine';
import { OpeningRect } from '../../../utils/wallGeometry';
import { generateFloorFramePlanSVG } from './floorDrawingUtils';

interface FloorDrawingProps {
  title: string;
  floorKey: string;
  state: ProjectState;
  floorMembers: FramingMember[];
  opening?: OpeningRect;
  joistHeight: number;
  getCutIdentifier: (nominal: string, length: number) => string;
}

export default function FloorDrawing({
  title,
  floorKey,
  state,
  floorMembers,
  opening,
  joistHeight,
  getCutIdentifier,
}: FloorDrawingProps) {
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!isMaximized) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMaximized(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMaximized]);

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
      const vbW = vb && vb[2] > 0 ? vb[2] : 5;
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

  const inlineSvgId = `floor-inline-svg-${floorKey}`;
  const modalSvgId = `floor-modal-svg-${floorKey}`;

  const renderSvgBox = (isModal: boolean) => {
    const svgId = isModal ? modalSvgId : inlineSvgId;
    const svgStr = generateFloorFramePlanSVG(
      state,
      floorMembers,
      opening,
      joistHeight,
      getCutIdentifier,
      false,
      svgId
    );
    return (
      <div
        onClick={isModal ? undefined : () => setIsMaximized(true)}
        style={{ cursor: isModal ? 'default' : 'zoom-in', width: '100%' }}
        dangerouslySetInnerHTML={{ __html: svgStr }}
      />
    );
  };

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
        gap: '6px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: '10px', color: '#ff8c00', fontWeight: 600, textTransform: 'uppercase' }}>
          {title} Plan Drawing
        </span>
        <span style={{ fontSize: '9px', color: '#888' }}>Click to enlarge / download</span>
      </div>

      {renderSvgBox(false)}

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
              width: '90%',
              maxWidth: '820px',
              boxShadow: '0 10px 40px rgba(0,0,0,0.6)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              cursor: 'default',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
              <h3 style={{ margin: 0, color: '#ff8c00', fontSize: '14px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {title} — Top-Down Framing Plan
              </h3>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  onClick={() => downloadSVG(modalSvgId, `floor-frame-${floorKey}.svg`)}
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
                  onClick={() => downloadPNG(modalSvgId, `floor-frame-${floorKey}.png`)}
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

            <div style={{ backgroundColor: '#151515', borderRadius: '8px', padding: '16px', border: '1px solid #333' }}>
              {renderSvgBox(true)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

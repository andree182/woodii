import { Shape } from 'three';

/** Creates a sloped parallelogram shape with plumb-cut vertical ends in slope-local coordinates. */
export function createSlopeShape(L: number, H: number, angleRad: number): Shape {
  const shape = new Shape();
  const tanTheta = Math.tan(angleRad);

  shape.moveTo(0, 0);
  shape.lineTo(L, 0);
  shape.lineTo(L - H * tanTheta, H);
  shape.lineTo(-H * tanTheta, H);
  shape.closePath();
  return shape;
}

/** Creates a sloped parallelogram centered at x = 0 so transparent sorting uses the slope's midpoint. */
export function createCenteredSlopeShape(L: number, H: number, angleRad: number): Shape {
  const shape = new Shape();
  const tanTheta = Math.tan(angleRad);
  const halfL = L / 2;

  shape.moveTo(-halfL, 0);
  shape.lineTo(halfL, 0);
  shape.lineTo(halfL - H * tanTheta, H);
  shape.lineTo(-halfL - H * tanTheta, H);
  shape.closePath();
  return shape;
}

/** Computes overlapped strip segments [start, end] along a continuous roof edge. */
export function computeOverlappedSegments(
  totalLen: number,
  pieceLen: number,
  overlap: number
): { start: number; end: number; index: number }[] {
  const safePiece = Math.max(0.2, pieceLen);
  const safeOverlap = Math.max(0, Math.min(overlap, safePiece * 0.5));
  if (totalLen <= safePiece + 1e-6) {
    return [{ start: 0, end: totalLen, index: 0 }];
  }
  const advance = safePiece - safeOverlap;
  const segments: { start: number; end: number; index: number }[] = [];
  let cursor = 0;
  let idx = 0;
  while (cursor < totalLen - 1e-4) {
    const end = Math.min(totalLen, cursor + safePiece);
    segments.push({ start: cursor, end, index: idx });
    if (end >= totalLen - 1e-4) break;
    cursor += advance;
    idx++;
  }
  return segments;
}

export function getMetalVisual(material: string): { color: string; metalness: number; roughness: number } {
  switch (material) {
    case 'aluminum':
      return { color: '#9aa3ab', metalness: 0.72, roughness: 0.32 };
    case 'copper':
      return { color: '#a85c38', metalness: 0.78, roughness: 0.32 };
    case 'pvc':
      return { color: '#3a3f44', metalness: 0.1, roughness: 0.55 };
    default:
      return { color: '#2f353b', metalness: 0.65, roughness: 0.36 };
  }
}

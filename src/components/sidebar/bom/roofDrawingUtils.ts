import { ProjectState } from '../../../types';
import { FramingMember } from '../../../utils/framingEngine';
import {
  RAFTER_HEIGHT,
  RAFTER_THICKNESS,
  getGableOverhang,
} from '../../../utils/framing/roofGenerator';
import { getTotalBuildingWallHeight } from '../../../utils/wallGeometry';

export interface RafterCutDetails {
  pitchDeg: number;
  plumbMitreDeg: number;     // Saw miter angle from 90° square cut (= pitchDeg)
  plumbCornerDeg: number;    // Acute corner angle at plumb cut (= 90° - pitchDeg)
  rafterHeight: number;
  rafterThickness: number;
  edgeLength: number;        // Actual length of both top & bottom edges of the rafter
  stockLength: number;       // Tip-to-tip board length needed before making the two parallel plumb cuts (L + H*tan(α))
  plumbSetback: number;      // Horizontal offset along the plank edge from long tip to short corner (H*tan(α))
  plumbFaceLength: number;   // Length of the angled plumb-cut end face across the plank (H/cos(α))
  eaveToWallEdge: number;    // Distance measured along bottom edge from eave tip to outer wall face
  ridgeHeightAbovePlate: number;
}

export interface DiagonalCutDetail {
  label: string;
  count: number;
  width: number;
  thickness: number;
  stockLength: number;       // Tip-to-tip stock board length along plank axis
  topEdgeLength: number;     // Actual measurable length of upper plank side
  bottomEdgeLength: number;  // Actual measurable length of lower plank side
  slopeDeg: number;          // Angle of brace above horizontal
  studCutMitreDeg: number;   // Single straight saw miter angle from 90° square cut against vertical stud (= slopeDeg)
  topCutLabel: string;       // Describes the opposite end cut ('Rafter' for sturdy attic, 'Right Stud' for monopitch)
  topCutMitreDeg: number;    // Saw miter angle from 90° square cut on the opposite end
}

export interface RoofCutSummary {
  roofType: 'saddle' | 'flat';
  rafter: RafterCutDetails;
  diagonals: DiagonalCutDetail[];
  collarTieLength?: number;
  collarTieHeightAbovePlate?: number;
  verticalStudHeights: { label: string; height: number; count: number }[];
  ridgeLength?: number;
  overhangBlockingLength?: number;
  eaveBlockingLength?: number;
}

/**
 * Computes exact carpentry cut angles and directly measurable edge lengths for all
 * roof framing members (rafters, miter-cut diagonals, studs, collar ties, ridge, blocking).
 */
export function computeRoofCutSummary(
  state: ProjectState,
  roofMembers: FramingMember[]
): RoofCutSummary {
  const { width } = state.dimensions;
  const { type, inclination, overhang: eaveOverhang } = state.roof;
  const angleRad = (inclination * Math.PI) / 180;
  const tanA = Math.tan(angleRad);
  const cosA = Math.cos(angleRad) || 1;
  const wallThickness = state.floors[0]?.walls[0]?.thickness || 0.15;
  const halfGableW = width / 2 + wallThickness * 0.5;
  const topElevation = getTotalBuildingWallHeight(state.floors, state.dimensions, state.structuralConfig);

  const sampleRafter = roofMembers.find((m) => m.type === 'rafter');
  const edgeLength = sampleRafter ? sampleRafter.size[0] : (halfGableW + eaveOverhang) / cosA;
  const rafterHeight = sampleRafter ? sampleRafter.size[1] : RAFTER_HEIGHT;
  const rafterThickness = sampleRafter ? sampleRafter.size[2] : RAFTER_THICKNESS;

  const plumbSetback = rafterHeight * tanA;
  const stockLength = edgeLength + plumbSetback;
  const plumbFaceLength = rafterHeight / cosA;
  const eaveToWallEdge = type === 'flat' ? eaveOverhang : eaveOverhang / cosA;
  const ridgeHeightAbovePlate =
    type === 'flat'
      ? (width + wallThickness) * tanA
      : halfGableW * tanA;

  const rafter: RafterCutDetails = {
    pitchDeg: inclination,
    plumbMitreDeg: inclination,
    plumbCornerDeg: Math.max(0, 90 - inclination),
    rafterHeight,
    rafterThickness,
    edgeLength,
    stockLength,
    plumbSetback,
    plumbFaceLength,
    eaveToWallEdge,
    ridgeHeightAbovePlate,
  };

  // Group unique miter-cut diagonals by geometry signature
  const diagGroups = new Map<string, DiagonalCutDetail>();
  const diagMembers = roofMembers.filter(
    (m) => (m.id.includes('attic-diag') || m.id.includes('monopitch-diag')) && m.profilePoints && m.profilePoints.length >= 3
  );

  diagMembers.forEach((m) => {
    const pts = m.profilePoints!;
    const webW = m.size[1];
    const halfW = webW / 2;

    const allLx = pts.map((p) => p[0]);
    const stockLen = Math.max(...allLx) - Math.min(...allLx);

    const topPts = pts.filter((p) => Math.abs(p[1] - halfW) <= 0.0025).map((p) => p[0]);
    const botPts = pts.filter((p) => Math.abs(p[1] + halfW) <= 0.0025).map((p) => p[0]);
    const topEdgeLength = topPts.length >= 2 ? Math.max(...topPts) - Math.min(...topPts) : stockLen;
    const bottomEdgeLength = botPts.length >= 2 ? Math.max(...botPts) - Math.min(...botPts) : stockLen;

    const rotZ = m.rotation[2];
    const slopeDeg =
      Math.atan2(Math.abs(Math.sin(rotZ)), Math.abs(Math.cos(rotZ))) * (180 / Math.PI);
    const studCutMitreDeg = slopeDeg;
    const isMonopitch = m.id.includes('monopitch-diag');
    // Monopitch has parallel stud cuts on both ends (= slopeDeg); sturdy attic top cut meets the sloped rafter
    const topCutLabel = isMonopitch ? 'Right Stud' : 'Rafter';
    const topCutMitreDeg = isMonopitch ? slopeDeg : Math.abs(90 - (slopeDeg + inclination));

    const bayIdx = isMonopitch ? m.id.split('-').pop() : '';
    const label = isMonopitch ? `Monopitch Diagonal #${Number(bayIdx) + 1}` : 'Sturdy Attic Diagonal Brace';
    const key = `${label}-${stockLen.toFixed(3)}-${slopeDeg.toFixed(1)}`;

    const existing = diagGroups.get(key);
    if (existing) {
      existing.count++;
    } else {
      diagGroups.set(key, {
        label,
        count: 1,
        width: webW,
        thickness: m.size[2],
        stockLength: stockLen,
        topEdgeLength,
        bottomEdgeLength,
        slopeDeg,
        studCutMitreDeg,
        topCutLabel,
        topCutMitreDeg,
      });
    }
  });

  // Vertical web studs (attic or monopitch)
  const studGroups = new Map<string, { label: string; height: number; count: number }>();
  roofMembers
    .filter((m) => m.id.includes('attic-stud') || m.id.includes('monopitch-stud'))
    .forEach((m) => {
      const isMono = m.id.includes('monopitch-stud');
      const studIdx = isMono ? m.id.split('-').pop() : '';
      const label = isMono ? `Monopitch Stud #${Number(studIdx) + 1}` : 'Attic Vertical Stud';
      const h = m.size[1];
      const key = `${label}-${h.toFixed(3)}`;
      const existing = studGroups.get(key);
      if (existing) {
        existing.count++;
      } else {
        studGroups.set(key, { label, height: h, count: 1 });
      }
    });

  const sampleCollar = roofMembers.find((m) => m.id.includes('roof-collar-tie'));
  const ridge = roofMembers.find((m) => m.id === 'roof-ridge-beam');
  const sampleOverhangBlock = roofMembers.find((m) => m.id.includes('roof-blocking-overhang'));
  const sampleEaveBlock = roofMembers.find((m) => m.id.includes('roof-blocking-eave'));

  return {
    roofType: type,
    rafter,
    diagonals: Array.from(diagGroups.values()),
    collarTieLength: sampleCollar ? sampleCollar.size[0] : undefined,
    collarTieHeightAbovePlate: sampleCollar ? sampleCollar.position[1] - topElevation : undefined,
    verticalStudHeights: Array.from(studGroups.values()),
    ridgeLength: ridge ? ridge.size[2] : undefined,
    overhangBlockingLength: sampleOverhangBlock ? sampleOverhangBlock.size[2] : undefined,
    eaveBlockingLength: sampleEaveBlock ? sampleEaveBlock.size[2] : undefined,
  };
}

/**
 * Selects a single representative internal truss/rafter bay (all members at one Z bay)
 * for clean 2D X–Y cross-section elevation rendering.
 */
function selectRepresentativeBayMembers(roofMembers: FramingMember[]): FramingMember[] {
  const rafters = roofMembers.filter((m) => m.type === 'rafter');
  if (rafters.length === 0) return [];

  // Prefer an internal rafter index that also has truss webs/ties if present
  const webMember = roofMembers.find(
    (m) =>
      m.id.includes('collar-tie') ||
      m.id.includes('attic-stud') ||
      m.id.includes('monopitch-stud')
  );
  let targetIdx: string;
  if (webMember) {
    // e.g. roof-collar-tie-2, roof-attic-stud-left-2, roof-monopitch-stud-2-0
    const parts = webMember.id.split('-');
    targetIdx = webMember.id.includes('monopitch-stud')
      ? parts[3]
      : parts[parts.length - 1];
  } else {
    const midRafter = rafters[Math.floor(rafters.length / 2)];
    targetIdx = midRafter.id.split('-').pop() || '0';
  }

  return roofMembers.filter((m) => {
    if (m.id === 'roof-ridge-beam') return true;
    if (m.id.includes('blocking')) return false;
    if (m.id.startsWith(`roof-monopitch-stud-${targetIdx}-`)) return true;
    if (m.id.startsWith(`roof-monopitch-diag-${targetIdx}-`)) return true;
    return m.id.endsWith(`-${targetIdx}`);
  });
}

function getMemberWorldPolygonXY(
  m: FramingMember,
  angleRad: number
): [number, number][] {
  const [px, py] = m.position;
  const [sx, sy] = m.size;
  const rotZ = m.rotation[2];
  const cosR = Math.cos(rotZ);
  const sinR = Math.sin(rotZ);

  const toWorld = (lx: number, ly: number): [number, number] => [
    px + lx * cosR - ly * sinR,
    py + lx * sinR + ly * cosR,
  ];

  if (m.profilePoints && m.profilePoints.length >= 3) {
    return m.profilePoints.map(([lx, ly]) => toWorld(lx, ly));
  }

  if (m.type === 'rafter') {
    const isLeft = m.id.includes('left');
    const sign = isLeft ? 1 : -1;
    const tanA = Math.tan(angleRad);
    const halfL = sx / 2;
    const halfH = sy / 2;
    const localPts: [number, number][] = [
      [-halfL - sign * halfH * tanA, -halfH],
      [halfL - sign * halfH * tanA, -halfH],
      [halfL + sign * halfH * tanA, halfH],
      [-halfL + sign * halfH * tanA, halfH],
    ];
    return localPts.map(([lx, ly]) => toWorld(lx, ly));
  }

  const hx = sx / 2;
  const hy = sy / 2;
  return [
    toWorld(-hx, -hy),
    toWorld(hx, -hy),
    toWorld(hx, hy),
    toWorld(-hx, hy),
  ];
}

function getRoofNominal(m: FramingMember): string {
  const [, h, d] = m.size;
  return d > 0.1 || h > 0.1 || m.type === 'rafter' || m.type === 'ridge' || m.id.includes('blocking')
    ? '2x6 (40x140mm)'
    : '2x4 (40x90mm)';
}

/**
 * Generates an annotated 2D cross-section elevation SVG of the roof truss/rafter assembly,
 * including cut angles, edge lengths, wall bearing lines, and a zoomed rafter cut detail strip.
 */
export function generateRoofCrossSectionSVG(
  state: ProjectState,
  roofMembers: FramingMember[],
  getCutIdentifier: (nominal: string, length: number) => string,
  isPrintVariant: boolean,
  svgId: string
): string {
  const bayMembers = selectRepresentativeBayMembers(roofMembers);
  const summary = computeRoofCutSummary(state, roofMembers);
  const { width } = state.dimensions;
  const { inclination, overhang: eaveOverhang } = state.roof;
  const angleRad = (inclination * Math.PI) / 180;
  const wallThickness = state.floors[0]?.walls[0]?.thickness || 0.15;
  const halfGableW = width / 2 + wallThickness * 0.5;
  const topElevation = getTotalBuildingWallHeight(state.floors, state.dimensions, state.structuralConfig);

  const polys = bayMembers.map((m) => ({
    member: m,
    pts: getMemberWorldPolygonXY(m, angleRad).map(([wx, wy]): [number, number] => [wx, wy - topElevation]),
  }));

  let minX = -halfGableW - eaveOverhang;
  let maxX = halfGableW + eaveOverhang;
  let minY = 0;
  let maxY = Math.max(0.5, summary.rafter.ridgeHeightAbovePlate + 0.25);

  polys.forEach(({ pts }) => {
    pts.forEach(([x, y]) => {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    });
  });

  const bgColor = isPrintVariant ? '#ffffff' : '#151515';
  const gridLineColor = isPrintVariant ? '#f0f0f0' : '#222222';
  const dimColor = isPrintVariant ? '#333333' : '#999999';
  const accentColor = isPrintVariant ? '#d46b00' : '#ff8c00';
  const angleColor = isPrintVariant ? '#0b66c3' : '#4fc3f7';
  const wallGuideColor = isPrintVariant ? '#888888' : '#555555';
  const textBg = bgColor;

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const marginX = Math.max(0.45, spanX * 0.11);
  const marginTop = 0.42;
  const detailBandH = Math.max(0.68, spanX * 0.16);
  const marginBottom = 0.42 + detailBandH;

  // Map engineering (x, y) [y up] -> SVG (sx, sy) [sy down]
  const toSvgX = (x: number) => x;
  const toSvgY = (y: number) => maxY - y;

  const viewMinX = minX - marginX;
  const viewMinY = -marginTop;
  const viewW = spanX + marginX * 2;
  const viewH = spanY + marginTop + marginBottom;

  const fs = Math.max(0.065, Math.min(0.11, spanX * 0.022));
  const fsSmall = fs * 0.82;
  const strokeThin = Math.max(0.004, spanX * 0.0012);

  // Render timber polygons (draw rafters/ridge first, then truss webs on top)
  const sortedPolys = [...polys].sort((a, b) => {
    const rank = (m: FramingMember) => (m.type === 'rafter' || m.type === 'ridge' ? 0 : 1);
    return rank(a.member) - rank(b.member);
  });

  let membersSvg = '';
  sortedPolys.forEach(({ member: m, pts }) => {
    const pointsAttr = pts.map(([x, y]) => `${toSvgX(x).toFixed(4)},${toSvgY(y).toFixed(4)}`).join(' ');
    let fill = isPrintVariant ? '#f7e5cc' : '#cd853f';
    let stroke = isPrintVariant ? '#9c6e3b' : '#8a521d';
    if (m.type === 'ridge') {
      fill = isPrintVariant ? '#e8cfa9' : '#b87333';
    } else if (m.id.includes('collar') || m.id.includes('chord')) {
      fill = isPrintVariant ? '#f5ead6' : '#d2b48c';
      stroke = isPrintVariant ? '#a68b67' : '#9c7c52';
    } else if (m.id.includes('stud')) {
      fill = isPrintVariant ? '#efe0c4' : '#c8a679';
      stroke = isPrintVariant ? '#9d7f57' : '#8c6c42';
    } else if (m.id.includes('diag')) {
      fill = isPrintVariant ? '#f2d9b1' : '#deb887';
      stroke = isPrintVariant ? '#9e7642' : '#9c7238';
    }

    const len = Math.max(m.size[0], m.size[1], m.size[2]);
    const idNum = getCutIdentifier(getRoofNominal(m), len);
    const cx = pts.reduce((acc, p) => acc + p[0], 0) / pts.length;
    const cy = pts.reduce((acc, p) => acc + p[1], 0) / pts.length;
    const strokeHalo = isPrintVariant ? '#ffffff' : '#151515';

    let labelSvg = '';
    if (idNum) {
      labelSvg = `<text x="${toSvgX(cx).toFixed(4)}" y="${toSvgY(cy).toFixed(4)}" font-size="${fsSmall.toFixed(4)}" fill="${accentColor}" font-weight="900" text-anchor="middle" dominant-baseline="middle" paint-order="stroke fill" stroke="${strokeHalo}" stroke-width="${(strokeThin * 2.5).toFixed(4)}" style="font-family: monospace;">${idNum}</text>`;
    }

    membersSvg += `
      <g>
        <polygon points="${pointsAttr}" fill="${fill}" stroke="${stroke}" stroke-width="${(strokeThin * 1.4).toFixed(4)}" />
        ${labelSvg}
      </g>
    `;
  });

  // Wall bearing reference lines (outer wall faces at ±halfGableW, wall plate datum at y = 0)
  const plateY = toSvgY(0);
  const guidesSvg = `
    <line x1="${toSvgX(minX - 0.1)}" y1="${plateY}" x2="${toSvgX(maxX + 0.1)}" y2="${plateY}" stroke="${wallGuideColor}" stroke-width="${strokeThin}" stroke-dasharray="0.06,0.04" />
    <line x1="${toSvgX(-halfGableW)}" y1="${plateY - 0.08}" x2="${toSvgX(-halfGableW)}" y2="${toSvgY(minY) + 0.12}" stroke="${wallGuideColor}" stroke-width="${strokeThin}" stroke-dasharray="0.04,0.03" />
    <line x1="${toSvgX(halfGableW)}" y1="${plateY - 0.08}" x2="${toSvgX(halfGableW)}" y2="${toSvgY(minY) + 0.12}" stroke="${wallGuideColor}" stroke-width="${strokeThin}" stroke-dasharray="0.04,0.03" />
    <text x="${toSvgX(-halfGableW)}" y="${toSvgY(minY) + 0.19}" font-size="${(fsSmall * 0.85).toFixed(4)}" fill="${wallGuideColor}" text-anchor="middle" style="font-family: sans-serif;">Wall</text>
    <text x="${toSvgX(halfGableW)}" y="${toSvgY(minY) + 0.19}" font-size="${(fsSmall * 0.85).toFixed(4)}" fill="${wallGuideColor}" text-anchor="middle" style="font-family: sans-serif;">Wall</text>
  `;

  // Pitch & cut angle annotations directly on the cross-section
  const r = summary.rafter;
  let angleCalloutsSvg = '';
  const arcR = Math.min(0.42, spanX * 0.09);

  if (summary.roofType === 'saddle') {
    // Pitch arc at right wall seat (halfGableW, 0) pointing up-left along rafter
    const ax = halfGableW;
    const ay = 0;
    const xArc1 = ax - arcR;
    const yArc1 = ay;
    const xArc2 = ax - arcR * Math.cos(angleRad);
    const yArc2 = ay + arcR * Math.sin(angleRad);
    angleCalloutsSvg += `
      <path d="M ${toSvgX(xArc1)} ${toSvgY(yArc1)} A ${arcR} ${arcR} 0 0 1 ${toSvgX(xArc2)} ${toSvgY(yArc2)}" fill="none" stroke="${angleColor}" stroke-width="${(strokeThin * 1.4).toFixed(4)}" />
      <text x="${toSvgX(ax - arcR - fs * 1.2)}" y="${toSvgY(ay + arcR * Math.sin(angleRad / 2) + fs * 0.15)}" font-size="${fsSmall.toFixed(4)}" fill="${angleColor}" font-weight="700" text-anchor="end" style="font-family: sans-serif;">${r.pitchDeg.toFixed(1)}° pitch</text>
      <text x="${toSvgX(0)}" y="${toSvgY(maxY) - 0.12}" font-size="${fsSmall.toFixed(4)}" fill="${angleColor}" font-weight="700" text-anchor="middle" style="font-family: sans-serif;">Plumb Cut: ${r.plumbMitreDeg.toFixed(1)}° miter (${r.plumbCornerDeg.toFixed(1)}° bevel)</text>
    `;

    // Label rafter edge length along right slope top
    const midSlopeX = halfGableW * 0.5;
    const midSlopeY = (halfGableW - midSlopeX) * Math.tan(angleRad) + r.rafterHeight / Math.cos(angleRad) + fs * 0.9;
    angleCalloutsSvg += `
      <text x="${toSvgX(midSlopeX)}" y="${toSvgY(midSlopeY)}" font-size="${fsSmall.toFixed(4)}" fill="${accentColor}" font-weight="700" text-anchor="middle" transform="rotate(${r.pitchDeg.toFixed(2)}, ${toSvgX(midSlopeX)}, ${toSvgY(midSlopeY)})" style="font-family: sans-serif;">Edge ${r.edgeLength.toFixed(2)}m (Stock ${r.stockLength.toFixed(2)}m)</text>
    `;
  } else {
    // Flat roof pitch arc at right (low) wall seat
    const ax = halfGableW;
    const ay = 0;
    const xArc1 = ax - arcR;
    const yArc1 = ay;
    const xArc2 = ax - arcR * Math.cos(angleRad);
    const yArc2 = ay + arcR * Math.sin(angleRad);
    if (inclination > 0.5) {
      angleCalloutsSvg += `
        <path d="M ${toSvgX(xArc1)} ${toSvgY(yArc1)} A ${arcR} ${arcR} 0 0 1 ${toSvgX(xArc2)} ${toSvgY(yArc2)}" fill="none" stroke="${angleColor}" stroke-width="${(strokeThin * 1.4).toFixed(4)}" />
      `;
    }
    angleCalloutsSvg += `
      <text x="${toSvgX(0)}" y="${toSvgY(maxY) - 0.12}" font-size="${fsSmall.toFixed(4)}" fill="${angleColor}" font-weight="700" text-anchor="middle" style="font-family: sans-serif;">Slope: ${r.pitchDeg.toFixed(1)}° | Plumb Cut: ${r.plumbMitreDeg.toFixed(1)}° miter (${r.plumbCornerDeg.toFixed(1)}° bevel)</text>
    `;
    const midY = (width / 2 + wallThickness / 2) * Math.tan(angleRad) + r.rafterHeight / Math.cos(angleRad) + fs * 1.0;
    angleCalloutsSvg += `
      <text x="${toSvgX(0)}" y="${toSvgY(midY)}" font-size="${fsSmall.toFixed(4)}" fill="${accentColor}" font-weight="700" text-anchor="middle" transform="rotate(${r.pitchDeg.toFixed(2)}, ${toSvgX(0)}, ${toSvgY(midY)})" style="font-family: sans-serif;">Edge ${r.edgeLength.toFixed(2)}m (Stock ${r.stockLength.toFixed(2)}m)</text>
    `;
  }

  // Overall dimensions: total horizontal roof width (bottom of cross-section) & total rise (left side)
  const dimBottomY = toSvgY(minY) + 0.30;
  const dimLeftX = toSvgX(minX) - 0.22;
  const totalRoofSpanX = maxX - minX;
  const dimsSvg = `
    <g>
      <line x1="${toSvgX(minX)}" y1="${dimBottomY}" x2="${toSvgX(maxX)}" y2="${dimBottomY}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <line x1="${toSvgX(minX)}" y1="${dimBottomY - 0.05}" x2="${toSvgX(minX)}" y2="${dimBottomY + 0.05}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <line x1="${toSvgX(maxX)}" y1="${dimBottomY - 0.05}" x2="${toSvgX(maxX)}" y2="${dimBottomY + 0.05}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <rect x="${toSvgX((minX + maxX) / 2) - fs * 4.5}" y="${dimBottomY - fs * 0.75}" width="${fs * 9}" height="${fs * 1.5}" fill="${textBg}" />
      <text x="${toSvgX((minX + maxX) / 2)}" y="${dimBottomY}" font-size="${fsSmall.toFixed(4)}" fill="${dimColor}" font-weight="600" text-anchor="middle" dominant-baseline="middle" style="font-family: sans-serif;">Span ${totalRoofSpanX.toFixed(2)}m (Eave ${eaveOverhang.toFixed(2)}m)</text>
    </g>
    <g>
      <line x1="${dimLeftX}" y1="${toSvgY(maxY)}" x2="${dimLeftX}" y2="${plateY}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <line x1="${dimLeftX - 0.05}" y1="${toSvgY(maxY)}" x2="${dimLeftX + 0.05}" y2="${toSvgY(maxY)}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <line x1="${dimLeftX - 0.05}" y1="${plateY}" x2="${dimLeftX + 0.05}" y2="${plateY}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <text x="${dimLeftX - fs * 0.7}" y="${(toSvgY(maxY) + plateY) / 2}" font-size="${fsSmall.toFixed(4)}" fill="${dimColor}" font-weight="600" text-anchor="middle" transform="rotate(-90, ${dimLeftX - fs * 0.7}, ${(toSvgY(maxY) + plateY) / 2})" style="font-family: sans-serif;">Rise ${maxY.toFixed(2)}m</text>
    </g>
  `;

  // Zoomed Rafter Cut Detail Diagram (bottom band): flat board with exact edge lengths, setback & miter angles
  const detailTopY = dimBottomY + 0.16;
  const detailBoxH = detailBandH - 0.08;
  const boardW = spanX * 0.76;
  const boardH = Math.min(detailBoxH * 0.34, 0.22);
  const boardLeft = (minX + maxX) / 2 - boardW / 2;
  const boardCenterY = detailTopY + detailBoxH * 0.56;
  const boardTop = boardCenterY - boardH / 2;
  const boardBot = boardCenterY + boardH / 2;
  // Exaggerate visual setback cleanly so cut geometry is readable even at low pitches
  const setbackVis = inclination > 0.5 ? Math.max(boardH * 0.22, Math.min(boardW * 0.14, boardH * Math.tan(angleRad))) : 0;
  const eaveMarkRatio = Math.max(0.08, Math.min(0.4, r.eaveToWallEdge / Math.max(0.1, r.edgeLength)));
  const eaveMarkX = boardLeft + boardW - setbackVis - (boardW - setbackVis) * eaveMarkRatio;

  const rafterDetailSvg = `
    <g>
      <rect x="${toSvgX(minX)}" y="${detailTopY}" width="${spanX}" height="${detailBoxH}" fill="${isPrintVariant ? '#f9f9f9' : '#1c1c1c'}" stroke="${isPrintVariant ? '#cccccc' : '#333333'}" stroke-width="${strokeThin}" rx="0.03" />
      <text x="${toSvgX(minX) + 0.08}" y="${detailTopY + fs * 1.1}" font-size="${fsSmall.toFixed(4)}" fill="${accentColor}" font-weight="700" style="font-family: sans-serif;">RAFTER CUT DETAIL (2x6 • ${Math.round(r.rafterThickness * 1000)}×${Math.round(r.rafterHeight * 1000)}mm stock)</text>
      <!-- Dashed rectangular stock outline -->
      <rect x="${boardLeft}" y="${boardTop}" width="${boardW}" height="${boardH}" fill="none" stroke="${wallGuideColor}" stroke-width="${(strokeThin * 0.9).toFixed(4)}" stroke-dasharray="0.04,0.03" />
      <!-- Mitered plumb-cut rafter board -->
      <polygon points="${boardLeft + setbackVis},${boardTop} ${boardLeft + boardW},${boardTop} ${boardLeft + boardW - setbackVis},${boardBot} ${boardLeft},${boardBot}" fill="${isPrintVariant ? '#f7e5cc' : '#cd853f'}" stroke="${isPrintVariant ? '#8a5a24' : '#f0b27a'}" stroke-width="${(strokeThin * 1.4).toFixed(4)}" />
      <!-- Wall bearing tick mark on bottom edge -->
      ${eaveOverhang > 0.01 ? `
        <line x1="${eaveMarkX}" y1="${boardBot - boardH * 0.25}" x2="${eaveMarkX}" y2="${boardBot + boardH * 0.45}" stroke="${angleColor}" stroke-width="${(strokeThin * 1.3).toFixed(4)}" />
        <text x="${(eaveMarkX + boardLeft + boardW - setbackVis) / 2}" y="${boardBot + fs * 1.15}" font-size="${(fsSmall * 0.85).toFixed(4)}" fill="${angleColor}" font-weight="600" text-anchor="middle" style="font-family: sans-serif;">Eave mark ${r.eaveToWallEdge.toFixed(2)}m</text>
      ` : ''}
      <!-- Top & Bottom actual edge lengths -->
      <text x="${boardLeft + setbackVis + (boardW - setbackVis) / 2}" y="${boardTop - fs * 0.45}" font-size="${(fsSmall * 0.9).toFixed(4)}" fill="${dimColor}" font-weight="700" text-anchor="middle" style="font-family: sans-serif;">Top edge: ${r.edgeLength.toFixed(3)}m  |  Total stock: ${r.stockLength.toFixed(3)}m</text>
      <text x="${boardLeft + (boardW - setbackVis) * 0.35}" y="${boardBot + fs * 1.15}" font-size="${(fsSmall * 0.9).toFixed(4)}" fill="${dimColor}" font-weight="700" text-anchor="middle" style="font-family: sans-serif;">Bottom edge: ${r.edgeLength.toFixed(3)}m</text>
      <!-- Plumb cut angle & setback callouts -->
      <text x="${boardLeft - 0.05}" y="${boardCenterY}" font-size="${(fsSmall * 0.82).toFixed(4)}" fill="${angleColor}" font-weight="700" text-anchor="end" dominant-baseline="middle" style="font-family: sans-serif;">${r.plumbMitreDeg.toFixed(1)}° cut</text>
      <text x="${boardLeft + boardW + 0.05}" y="${boardCenterY - fs * 0.4}" font-size="${(fsSmall * 0.82).toFixed(4)}" fill="${angleColor}" font-weight="700" text-anchor="start" dominant-baseline="middle" style="font-family: sans-serif;">Setback ${(r.plumbSetback * 100).toFixed(1)}cm</text>
      <text x="${boardLeft + boardW + 0.05}" y="${boardCenterY + fs * 0.55}" font-size="${(fsSmall * 0.82).toFixed(4)}" fill="${dimColor}" font-weight="600" text-anchor="start" dominant-baseline="middle" style="font-family: sans-serif;">Cut face ${(r.plumbFaceLength * 100).toFixed(1)}cm</text>
    </g>
  `;

  return `
    <svg id="${svgId}" width="100%" viewBox="${viewMinX.toFixed(4)} ${viewMinY.toFixed(4)} ${viewW.toFixed(4)} ${viewH.toFixed(4)}" style="background-color: ${bgColor}; border-radius: 4px; border: 1px solid ${isPrintVariant ? '#ccc' : '#222'}; display: block; max-height: 440px;">
      <defs>
        <pattern id="grid-${svgId}" width="0.2" height="0.2" patternUnits="userSpaceOnUse">
          <path d="M 0.2 0 L 0 0 0 0.2" fill="none" stroke="${gridLineColor}" stroke-width="${(strokeThin * 0.9).toFixed(4)}" />
        </pattern>
      </defs>
      <rect x="${viewMinX.toFixed(4)}" y="${viewMinY.toFixed(4)}" width="${viewW.toFixed(4)}" height="${viewH.toFixed(4)}" fill="url(#grid-${svgId})" />
      ${guidesSvg}
      ${membersSvg}
      ${angleCalloutsSvg}
      ${dimsSvg}
      ${rafterDetailSvg}
    </svg>
  `;
}

/**
 * Generates a top-down (X–Z) roof framing layout SVG showing all rafters, ridge beam,
 * gable overhang ladder blocking, wall-line eave blocking, building footprint, and spacing dimensions.
 */
export function generateRoofPlanSVG(
  state: ProjectState,
  roofMembers: FramingMember[],
  isPrintVariant: boolean,
  svgId: string
): string {
  const { width, depth } = state.dimensions;
  const { overhang: eaveOverhang, inclination, type } = state.roof;
  const gableOverhang = getGableOverhang(state.roof);
  const angleRad = (inclination * Math.PI) / 180;
  const cosA = Math.cos(angleRad) || 1;
  const wallThickness = state.floors[0]?.walls[0]?.thickness || 0.15;
  const halfGableW = width / 2 + wallThickness * 0.5;
  const halfRoofW =
    type === 'flat'
      ? (((width + wallThickness) / cosA + eaveOverhang * 2) / 2) * cosA
      : halfGableW + eaveOverhang;
  const halfRoofD = depth / 2 + gableOverhang;

  const bgColor = isPrintVariant ? '#ffffff' : '#151515';
  const gridLineColor = isPrintVariant ? '#f0f0f0' : '#222222';
  const dimColor = isPrintVariant ? '#333333' : '#999999';
  const accentColor = isPrintVariant ? '#d46b00' : '#ff8c00';

  const margin = 0.52;
  const viewMinX = -halfRoofW - margin;
  const viewMinZ = -halfRoofD - margin;
  const viewW = halfRoofW * 2 + margin * 2;
  const viewD = halfRoofD * 2 + margin * 2;
  const strokeThin = Math.max(0.005, Math.max(viewW, viewD) * 0.0012);
  const fs = Math.max(0.07, Math.min(0.11, Math.max(viewW, viewD) * 0.02));

  let membersSvg = '';
  const rafterZSet = new Set<number>();

  roofMembers.forEach((m) => {
    const [px, , pz] = m.position;
    const [sx, , sz] = m.size;
    const rotZ = m.rotation[2];

    if (m.type === 'rafter') {
      rafterZSet.add(Math.round(pz * 1000) / 1000);
      const projX = Math.abs(sx * Math.cos(rotZ));
      membersSvg += `<rect x="${(px - projX / 2).toFixed(4)}" y="${(pz - sz / 2).toFixed(4)}" width="${projX.toFixed(4)}" height="${sz.toFixed(4)}" fill="${isPrintVariant ? '#f5dfc0' : '#cd853f'}" stroke="${isPrintVariant ? '#9c6e3b' : '#8a521d'}" stroke-width="${strokeThin}" />`;
    } else if (m.type === 'ridge') {
      membersSvg += `<rect x="${(px - sx / 2).toFixed(4)}" y="${(pz - sz / 2).toFixed(4)}" width="${sx.toFixed(4)}" height="${sz.toFixed(4)}" fill="${isPrintVariant ? '#e0bd89' : '#b87333'}" stroke="${isPrintVariant ? '#7a4d1d' : '#6e3f12'}" stroke-width="${(strokeThin * 1.2).toFixed(4)}" />`;
    } else if (m.id.includes('blocking')) {
      const projX = Math.max(0.03, Math.abs(sx * Math.cos(rotZ)));
      membersSvg += `<rect x="${(px - projX / 2).toFixed(4)}" y="${(pz - sz / 2).toFixed(4)}" width="${projX.toFixed(4)}" height="${sz.toFixed(4)}" fill="${isPrintVariant ? '#ecd4ae' : '#caa376'}" stroke="${isPrintVariant ? '#8c6b43' : '#8a6840'}" stroke-width="${strokeThin}" />`;
    }
  });

  // Dashed building wall footprint
  const footprintSvg = `
    <rect x="${(-halfGableW).toFixed(4)}" y="${(-depth / 2).toFixed(4)}" width="${(halfGableW * 2).toFixed(4)}" height="${depth.toFixed(4)}" fill="none" stroke="${accentColor}" stroke-width="${(strokeThin * 1.4).toFixed(4)}" stroke-dasharray="0.08,0.05" />
  `;

  // Right-side Z spacing chain between rafters
  const sortedZs = Array.from(rafterZSet).sort((a, b) => a - b);
  let spacingSvg = '';
  const chainX = halfRoofW + 0.22;
  if (sortedZs.length > 1) {
    spacingSvg += `<line x1="${chainX}" y1="${sortedZs[0]}" x2="${chainX}" y2="${sortedZs[sortedZs.length - 1]}" stroke="${dimColor}" stroke-width="${strokeThin}" />`;
    sortedZs.forEach((z, idx) => {
      spacingSvg += `<line x1="${chainX - 0.04}" y1="${z}" x2="${chainX + 0.04}" y2="${z}" stroke="${dimColor}" stroke-width="${strokeThin}" />`;
      if (idx < sortedZs.length - 1) {
        const dist = sortedZs[idx + 1] - z;
        if (dist >= 0.08) {
          const midZ = (z + sortedZs[idx + 1]) / 2;
          spacingSvg += `<text x="${chainX + 0.07}" y="${midZ}" font-size="${(fs * 0.78).toFixed(4)}" fill="${dimColor}" dominant-baseline="middle" style="font-family: sans-serif;">${Math.round(dist * 100)}cm</text>`;
        }
      }
    });
  }

  // Overall X and Z dimensions
  const dimBottomZ = halfRoofD + 0.24;
  const dimLeftX = -halfRoofW - 0.24;
  const dimsSvg = `
    <g>
      <line x1="${-halfRoofW}" y1="${dimBottomZ}" x2="${halfRoofW}" y2="${dimBottomZ}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <line x1="${-halfRoofW}" y1="${dimBottomZ - 0.05}" x2="${-halfRoofW}" y2="${dimBottomZ + 0.05}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <line x1="${halfRoofW}" y1="${dimBottomZ - 0.05}" x2="${halfRoofW}" y2="${dimBottomZ + 0.05}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <text x="0" y="${dimBottomZ + fs * 1.1}" font-size="${fs.toFixed(4)}" fill="${dimColor}" font-weight="600" text-anchor="middle" style="font-family: sans-serif;">Roof Width ${(halfRoofW * 2).toFixed(2)}m</text>
    </g>
    <g>
      <line x1="${dimLeftX}" y1="${-halfRoofD}" x2="${dimLeftX}" y2="${halfRoofD}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <line x1="${dimLeftX - 0.05}" y1="${-halfRoofD}" x2="${dimLeftX + 0.05}" y2="${-halfRoofD}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <line x1="${dimLeftX - 0.05}" y1="${halfRoofD}" x2="${dimLeftX + 0.05}" y2="${halfRoofD}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <text x="${dimLeftX - fs * 0.9}" y="0" font-size="${fs.toFixed(4)}" fill="${dimColor}" font-weight="600" text-anchor="middle" transform="rotate(-90, ${dimLeftX - fs * 0.9}, 0)" style="font-family: sans-serif;">Roof Depth ${(halfRoofD * 2).toFixed(2)}m (Gable ${gableOverhang.toFixed(2)}m)</text>
    </g>
  `;

  return `
    <svg id="${svgId}" width="100%" viewBox="${viewMinX.toFixed(4)} ${viewMinZ.toFixed(4)} ${viewW.toFixed(4)} ${viewD.toFixed(4)}" style="background-color: ${bgColor}; border-radius: 4px; border: 1px solid ${isPrintVariant ? '#ccc' : '#222'}; display: block; max-height: 400px;">
      <defs>
        <pattern id="grid-${svgId}" width="0.2" height="0.2" patternUnits="userSpaceOnUse">
          <path d="M 0.2 0 L 0 0 0 0.2" fill="none" stroke="${gridLineColor}" stroke-width="${(strokeThin * 0.9).toFixed(4)}" />
        </pattern>
      </defs>
      <rect x="${viewMinX.toFixed(4)}" y="${viewMinZ.toFixed(4)}" width="${viewW.toFixed(4)}" height="${viewD.toFixed(4)}" fill="url(#grid-${svgId})" />
      ${membersSvg}
      ${footprintSvg}
      ${spacingSvg}
      ${dimsSvg}
    </svg>
  `;
}

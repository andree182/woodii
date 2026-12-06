import { ProjectState } from '../../../types';
import { FramingMember, getWallLayers } from '../../../utils/framingEngine';
import { OpeningRect } from '../../../utils/wallGeometry';

/**
 * Generates a top-down (X–Z) floor / roof-floor joist frame plan SVG showing:
 * - Front & back rim joists, regular joists, tail joists, opening trimmers & headers, and floor blocking
 * - Dashed opening cutout rectangle (stairwell / attic hatch) when present
 * - Center-to-center joist spacing dimension chain along X + overall outer frame width & depth
 * - Cut identifier badges matching the BOM cut list
 */
export function generateFloorFramePlanSVG(
  state: ProjectState,
  floorMembers: FramingMember[],
  opening: OpeningRect | undefined,
  joistHeight: number,
  getCutIdentifier: (nominal: string, length: number) => string,
  isPrintVariant: boolean,
  svgId: string
): string {
  const { width, depth } = state.dimensions;
  const { outer, middle, inner } = getWallLayers(state);
  const T_total = outer + middle + inner;
  const outerW = width + T_total - 2 * outer;
  const outerD = depth + T_total - 2 * outer;
  const halfW = outerW / 2;
  const halfD = outerD / 2;

  const bgColor = isPrintVariant ? '#ffffff' : '#151515';
  const gridLineColor = isPrintVariant ? '#f0f0f0' : '#222222';
  const dimColor = isPrintVariant ? '#333333' : '#999999';
  const accentColor = isPrintVariant ? '#d46b00' : '#ff8c00';
  const strokeHalo = isPrintVariant ? '#ffffff' : '#151515';

  const margin = 0.52;
  const viewMinX = -halfW - margin;
  const viewMinZ = -halfD - margin;
  const viewW = outerW + margin * 2;
  const viewD = outerD + margin * 2;
  const strokeThin = Math.max(0.004, Math.max(viewW, viewD) * 0.0012);
  const fs = Math.max(0.065, Math.min(0.10, Math.max(viewW, viewD) * 0.02));

  let membersSvg = '';
  const joistXs: number[] = [];

  floorMembers.forEach((m) => {
    const [px, , pz] = m.position;
    const [sx, , sz] = m.size;
    const len = Math.max(m.size[0], m.size[1], m.size[2]);
    const nominal = m.size[2] > 0.1 || m.type === 'joist' || m.id.includes('rim')
      ? '2x6 (40x140mm)'
      : '2x4 (40x90mm)';
    const idNum = getCutIdentifier(nominal, len);

    let fill = isPrintVariant ? '#f7e5cc' : '#d2b48c';
    let stroke = isPrintVariant ? '#a68b67' : '#9c7c52';
    if (m.id.includes('rim')) {
      fill = isPrintVariant ? '#e8cfa9' : '#cdaa7d';
      stroke = isPrintVariant ? '#8f6d3d' : '#85653b';
    } else if (m.id.includes('trimmer') || m.id.includes('header')) {
      fill = isPrintVariant ? '#e5c191' : '#b58a5c';
      stroke = isPrintVariant ? '#7c582a' : '#785630';
    } else if (m.id.includes('blocking')) {
      fill = isPrintVariant ? '#f0dec0' : '#caa376';
      stroke = isPrintVariant ? '#9c7f58' : '#8f6f47';
    }

    if (m.id.includes('-joist-') || m.id.includes('trimmer')) {
      const rx = Math.round(px * 1000) / 1000;
      if (!joistXs.includes(rx)) joistXs.push(rx);
    }

    const isVerticalZ = sz > sx * 1.4;
    const rotStr = isVerticalZ && sz > 0.5 ? `transform="rotate(-90, ${px.toFixed(4)}, ${pz.toFixed(4)})"` : '';
    const labelSvg = idNum
      ? `<text x="${px.toFixed(4)}" y="${pz.toFixed(4)}" font-size="${(fs * 0.72).toFixed(4)}" fill="${accentColor}" font-weight="900" text-anchor="middle" dominant-baseline="middle" paint-order="stroke fill" stroke="${strokeHalo}" stroke-width="${(strokeThin * 2.2).toFixed(4)}" ${rotStr} style="font-family: monospace;">${idNum}</text>`
      : '';

    membersSvg += `
      <g>
        <rect x="${(px - sx / 2).toFixed(4)}" y="${(pz - sz / 2).toFixed(4)}" width="${sx.toFixed(4)}" height="${sz.toFixed(4)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeThin}" />
        ${labelSvg}
      </g>
    `;
  });

  // Dashed opening cutout box when floor/roof opening exists
  let openingSvg = '';
  if (opening) {
    const ox = opening.x - opening.width / 2;
    const oz = opening.z - opening.depth / 2;
    openingSvg = `
      <g>
        <rect x="${ox.toFixed(4)}" y="${oz.toFixed(4)}" width="${opening.width.toFixed(4)}" height="${opening.depth.toFixed(4)}" fill="rgba(255,140,0,0.08)" stroke="${accentColor}" stroke-width="${(strokeThin * 1.5).toFixed(4)}" stroke-dasharray="0.06,0.04" />
        <text x="${opening.x.toFixed(4)}" y="${opening.z.toFixed(4)}" font-size="${(fs * 0.85).toFixed(4)}" fill="${accentColor}" font-weight="700" text-anchor="middle" dominant-baseline="middle" style="font-family: sans-serif;">OPENING ${opening.width.toFixed(2)}×${opening.depth.toFixed(2)}m</text>
      </g>
    `;
  }

  // Top X-axis spacing chain across joists
  joistXs.sort((a, b) => a - b);
  let spacingSvg = '';
  const chainZ = -halfD - 0.18;
  if (joistXs.length > 1) {
    spacingSvg += `<line x1="${joistXs[0]}" y1="${chainZ}" x2="${joistXs[joistXs.length - 1]}" y2="${chainZ}" stroke="${dimColor}" stroke-width="${strokeThin}" />`;
    joistXs.forEach((x, idx) => {
      spacingSvg += `<line x1="${x}" y1="${chainZ - 0.04}" x2="${x}" y2="${chainZ + 0.04}" stroke="${dimColor}" stroke-width="${strokeThin}" />`;
      if (idx < joistXs.length - 1) {
        const dist = joistXs[idx + 1] - x;
        if (dist >= 0.12) {
          const midX = (x + joistXs[idx + 1]) / 2;
          spacingSvg += `<text x="${midX}" y="${chainZ - 0.07}" font-size="${(fs * 0.72).toFixed(4)}" fill="${dimColor}" text-anchor="middle" style="font-family: sans-serif;">${Math.round(dist * 100)}</text>`;
        }
      }
    });
  }

  // Overall frame width (bottom) & depth (left) + joist section badge
  const dimBottomZ = halfD + 0.22;
  const dimLeftX = -halfW - 0.22;
  const dimsSvg = `
    <g>
      <line x1="${-halfW}" y1="${dimBottomZ}" x2="${halfW}" y2="${dimBottomZ}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <line x1="${-halfW}" y1="${dimBottomZ - 0.05}" x2="${-halfW}" y2="${dimBottomZ + 0.05}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <line x1="${halfW}" y1="${dimBottomZ - 0.05}" x2="${halfW}" y2="${dimBottomZ + 0.05}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <text x="0" y="${dimBottomZ + fs * 1.15}" font-size="${fs.toFixed(4)}" fill="${dimColor}" font-weight="600" text-anchor="middle" style="font-family: sans-serif;">Frame Width ${outerW.toFixed(2)}m • Joist 40×${Math.round(joistHeight * 1000)}mm</text>
    </g>
    <g>
      <line x1="${dimLeftX}" y1="${-halfD}" x2="${dimLeftX}" y2="${halfD}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <line x1="${dimLeftX - 0.05}" y1="${-halfD}" x2="${dimLeftX + 0.05}" y2="${-halfD}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <line x1="${dimLeftX - 0.05}" y1="${halfD}" x2="${dimLeftX + 0.05}" y2="${halfD}" stroke="${dimColor}" stroke-width="${strokeThin}" />
      <text x="${dimLeftX - fs * 0.9}" y="0" font-size="${fs.toFixed(4)}" fill="${dimColor}" font-weight="600" text-anchor="middle" transform="rotate(-90, ${dimLeftX - fs * 0.9}, 0)" style="font-family: sans-serif;">Frame Depth ${outerD.toFixed(2)}m</text>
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
      ${openingSvg}
      ${spacingSvg}
      ${dimsSvg}
    </svg>
  `;
}

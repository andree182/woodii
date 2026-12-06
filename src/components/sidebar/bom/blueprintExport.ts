import { ProjectState } from '../../../types';
import { FramingMember } from '../../../utils/framingEngine';
import { calculateCoversBOM } from '../../../utils/coversCalculator';
import {
  getFlashingMaterialLabel,
  getFloorBaseElevation,
  getFloorHeight,
  getFloorJoistHeightAtLevel,
  getGutterMaterialLabel,
  getInsulationLabel,
  getSheetingLabel,
  getSideCoverLabel,
  getWallDisplayTitle,
  getWallLength,
  isRoofFloorEnabled,
} from '../../../utils/wallGeometry';
import {
  AnyWall,
  ConsolidatedBOMItem,
  countProjectOpenings,
  generateWallSVGString,
  getWallMemberDetails,
} from './bomUtils';
import {
  computeRoofCutSummary,
  generateRoofCrossSectionSVG,
  generateRoofPlanSVG,
} from './roofDrawingUtils';
import { generateFloorFramePlanSVG } from './floorDrawingUtils';

export interface BlueprintExportLists {
  foundationList: ConsolidatedBOMItem[];
  floorList: ConsolidatedBOMItem[];
  wallList: ConsolidatedBOMItem[];
  roofList: ConsolidatedBOMItem[];
}

function generateHTMLTableForList(list: ConsolidatedBOMItem[], title: string): string {
  if (list.length === 0) return '';
  const rows = list
    .map(
      (item) => `
        <tr>
          <td style="padding: 8px; border-bottom: 1px solid #ddd; font-weight: bold; color: #ff8c00;">${item.idNum}</td>
          <td style="padding: 8px; border-bottom: 1px solid #ddd;">${item.nominal}</td>
          <td style="padding: 8px; border-bottom: 1px solid #ddd; text-align: right;">${item.length.toFixed(2)}m</td>
          <td style="padding: 8px; border-bottom: 1px solid #ddd; text-align: right;">${item.count}</td>
          <td style="padding: 8px; border-bottom: 1px solid #ddd; text-align: right; font-weight: bold;">${(item.length * item.count).toFixed(2)}m</td>
        </tr>
      `
    )
    .join('');

  return `
    <h3 style="color: #444; font-size: 13px; text-transform: uppercase; margin-top: 20px; margin-bottom: 8px; border-left: 3px solid #ff8c00; padding-left: 8px; letter-spacing: 0.03em;">${title}</h3>
    <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px; border: 1px solid #ddd;">
      <thead>
        <tr style="background-color: #f2f2f2; font-size: 11px;">
          <th style="padding: 8px; text-align: left; border: 1px solid #ddd; width: 60px;">ID</th>
          <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Lumber/Hardware Type</th>
          <th style="padding: 8px; text-align: right; border: 1px solid #ddd; width: 100px;">Cut Length</th>
          <th style="padding: 8px; text-align: right; border: 1px solid #ddd; width: 80px;">Quantity</th>
          <th style="padding: 8px; text-align: right; border: 1px solid #ddd; width: 120px;">Total Length</th>
        </tr>
      </thead>
      <tbody>
        ${rows}
      </tbody>
    </table>
  `;
}

function generateHTMLTableForCovers(state: ProjectState): string {
  const coversBOM = calculateCoversBOM(state);
  const { roof, walls, insulation, flashing, gutters, totals } = coversBOM;
  const { topCover } = state;

  const roofHtml = `
    <h3 style="color: #444; font-size: 13px; text-transform: uppercase; margin-top: 20px; margin-bottom: 8px; border-left: 3px solid #ff8c00; padding-left: 8px; letter-spacing: 0.03em;">Roof Sheathing & Top Cover</h3>
    <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px; border: 1px solid #ddd;">
      <thead>
        <tr style="background-color: #f2f2f2; font-size: 11px;">
          <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Component</th>
          <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Material Specification</th>
          <th style="padding: 8px; text-align: right; border: 1px solid #ddd; width: 120px;">Area / Exposure</th>
          <th style="padding: 8px; text-align: right; border: 1px solid #ddd; width: 120px;">Estimated Qty</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Roof Area</td>
          <td style="padding: 8px; border: 1px solid #ddd; color: #666;">Total surface area of roof slopes</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${roof.roofArea.toFixed(2)} m²</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right; font-weight: bold;">-</td>
        </tr>
        ${topCover.sheetingMaterial !== 'none' ? `
        <tr>
          <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Roof Sheathing</td>
          <td style="padding: 8px; border: 1px solid #ddd;">${getSheetingLabel(topCover.sheetingMaterial)} (${topCover.sheetingThickness * 1000}mm)</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${roof.sheetingArea.toFixed(2)} m²</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right; font-weight: bold;">${totals.roofSheetingSheets} sheets</td>
        </tr>
        ` : ''}
        <tr>
          <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Roof Top Cover</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-transform: capitalize;">${topCover.material} (${topCover.width}x${topCover.height}m)</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">Exp: ${topCover.visibleWidth}x${topCover.visibleHeight}m</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right; font-weight: bold;">
            ${topCover.material === 'shingles' ? `${totals.roofShinglesCount} pcs` : topCover.material === 'tiles' ? `${totals.roofTilesCount} pcs` : `${totals.roofPlatesCount} pcs`}<br/>
            <span style="font-size: 10px; font-weight: normal; color: #666;">(${roof.rowsCount} rows × ${roof.piecesPerRow} pcs)</span>
          </td>
        </tr>
        ${state.roofCovers && state.roofCovers.soffitMaterial !== 'none' ? `
        <tr>
          <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Roof Soffit (Bottom Cover)</td>
          <td style="padding: 8px; border: 1px solid #ddd;">Wooden Soffit (${state.roofCovers.soffitWidth * 1000}x${state.roofCovers.soffitThickness * 1000}mm)</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${totals.soffitMeters.toFixed(1)} m</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right; font-weight: bold;">${totals.soffitPieces} boards (4.0m)</td>
        </tr>
        ` : ''}
        ${state.roofCovers && state.roofCovers.fasciaMaterial !== 'none' ? `
        <tr>
          <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Eaves Fascia Board</td>
          <td style="padding: 8px; border: 1px solid #ddd;">Wooden Fascia (${state.roofCovers.fasciaHeight * 1000}x${state.roofCovers.fasciaThickness * 1000}mm)</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${totals.fasciaMeters.toFixed(1)} m</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right; font-weight: bold;">${totals.fasciaPieces} boards (4.0m)</td>
        </tr>
        ` : ''}
        ${state.roofCovers && state.roofCovers.gableMaterial !== 'none' ? `
        <tr>
          <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Gable Wind Board</td>
          <td style="padding: 8px; border: 1px solid #ddd;">Wooden Wind Board (${state.roofCovers.gableHeight * 1000}x${state.roofCovers.gableThickness * 1000}mm)</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${totals.gableMeters.toFixed(1)} m</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right; font-weight: bold;">${totals.gablePieces} boards (4.0m)</td>
        </tr>
        ` : ''}
        ${flashing.material !== 'none' ? `
        <tr>
          <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Roof Flashing (Eaves &amp; Gable)</td>
          <td style="padding: 8px; border: 1px solid #ddd;">${getFlashingMaterialLabel(flashing.material)} (${(flashing.width * 1000).toFixed(0)}mm strip, ${(flashing.overlap * 1000).toFixed(0)}mm overlap)</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${flashing.totalNetMeters.toFixed(1)} m net<br/><span style="font-size: 10px; color: #666;">+${flashing.totalOverlapMeters.toFixed(2)}m lap (${flashing.overlapJoints} joints)</span></td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right; font-weight: bold;">${flashing.totalPieces} pcs (${flashing.pieceLength.toFixed(1)}m)<br/><span style="font-size: 10px; font-weight: normal; color: #666;">${flashing.eavePieces} L-eave + ${flashing.gablePieces} T-side/top</span></td>
        </tr>
        ` : ''}
        ${gutters.material !== 'none' ? `
        <tr>
          <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Rain Gutters</td>
          <td style="padding: 8px; border: 1px solid #ddd;">${getGutterMaterialLabel(gutters.material)} Ø${(gutters.gutterDiameter * 1000).toFixed(0)}mm (${gutters.gutterRuns} ${gutters.gutterRuns === 1 ? 'eave' : 'eaves'})<br/><span style="font-size: 10px; color: #666;">${gutters.gutterBrackets} brackets, ${gutters.endCaps} end caps, ${gutters.outlets} outlets${gutters.gutterConnectors > 0 ? `, ${gutters.gutterConnectors} connectors` : ''}</span></td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${gutters.gutterMeters.toFixed(1)} m</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right; font-weight: bold;">${gutters.gutterSections} pcs (${gutters.gutterSectionLength.toFixed(1)}m)</td>
        </tr>
        <tr>
          <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Downspouts</td>
          <td style="padding: 8px; border: 1px solid #ddd;">${getGutterMaterialLabel(gutters.material)} Ø${(gutters.downspoutDiameter * 1000).toFixed(0)}mm (${gutters.downspoutCount} ${gutters.downspoutCount === 1 ? 'stack' : 'stacks'})<br/><span style="font-size: 10px; color: #666;">${gutters.downspoutElbows} elbows/shoes, ${gutters.downspoutClamps} wall clamps</span></td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${gutters.downspoutMeters.toFixed(1)} m</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right; font-weight: bold;">${gutters.downspoutPieces} pcs (${gutters.gutterSectionLength.toFixed(1)}m)</td>
        </tr>
        ` : ''}
      </tbody>
    </table>
  `;

  const wallsHtml = `
    <h3 style="color: #444; font-size: 13px; text-transform: uppercase; margin-top: 20px; margin-bottom: 8px; border-left: 3px solid #ff8c00; padding-left: 8px; letter-spacing: 0.03em;">Wall Sheathing & Cladding Plan</h3>
    <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px; border: 1px solid #ddd;">
      <thead>
        <tr style="background-color: #f2f2f2; font-size: 11px;">
          <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Wall Name</th>
          <th style="padding: 8px; text-align: right; border: 1px solid #ddd; width: 80px;">Net Area</th>
          <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">External Cladding / Lining</th>
          <th style="padding: 8px; text-align: right; border: 1px solid #ddd; width: 120px;">Ext Qty</th>
          <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Internal Lining</th>
          <th style="padding: 8px; text-align: right; border: 1px solid #ddd; width: 120px;">Int Qty</th>
        </tr>
      </thead>
      <tbody>
        ${walls.map((w) => `
          <tr style="font-size: 11px;">
            <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">${w.wallTitle}</td>
            <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${w.netArea.toFixed(2)} m²</td>
            <td style="padding: 8px; border: 1px solid #ddd;">${getSideCoverLabel(w.external.material)}</td>
            <td style="padding: 8px; border: 1px solid #ddd; text-align: right; font-weight: bold;">
              ${w.external.material !== 'none' ? (
                w.external.material === 'rhombus' || w.external.material === 'decking'
                  ? `${w.external.piecesCount} pcs (${w.external.linearMeters.toFixed(1)}m)`
                  : `${w.external.piecesCount} sheets`
              ) : '-'}
            </td>
            <td style="padding: 8px; border: 1px solid #ddd;">${getSideCoverLabel(w.internal.material)}</td>
            <td style="padding: 8px; border: 1px solid #ddd; text-align: right; font-weight: bold;">
              ${w.internal.material !== 'none' ? (
                w.internal.material === 'decking'
                  ? `${w.internal.piecesCount} pcs (${w.internal.linearMeters.toFixed(1)}m)`
                  : `${w.internal.piecesCount} sheets`
              ) : '-'}
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  const insulationHtml =
    insulation.material !== 'none' && insulation.zones.length > 0
      ? `
    <h3 style="color: #444; font-size: 13px; text-transform: uppercase; margin-top: 20px; margin-bottom: 8px; border-left: 3px solid #ff8c00; padding-left: 8px; letter-spacing: 0.03em;">
      Insulation Schedule — ${getInsulationLabel(insulation.material)} (${(insulation.sheetLength * 1000).toFixed(0)}×${(insulation.sheetWidth * 1000).toFixed(0)}mm, ${insulation.sheetsPerPack} pcs/pack)
    </h3>
    <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px; border: 1px solid #ddd;">
      <thead>
        <tr style="background-color: #f2f2f2; font-size: 11px;">
          <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Assembly Zone</th>
          <th style="padding: 8px; text-align: right; border: 1px solid #ddd; width: 90px;">Thickness</th>
          <th style="padding: 8px; text-align: right; border: 1px solid #ddd; width: 90px;">Net Area</th>
          <th style="padding: 8px; text-align: right; border: 1px solid #ddd; width: 90px;">Volume</th>
          <th style="padding: 8px; text-align: right; border: 1px solid #ddd; width: 130px;">Sheets / Packs</th>
        </tr>
      </thead>
      <tbody>
        ${insulation.zones
          .map(
            (z) => `
          <tr style="font-size: 11px;">
            <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">${z.zone}</td>
            <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${z.thicknessMm} mm</td>
            <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${z.netArea.toFixed(2)} m²</td>
            <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${z.volumeM3.toFixed(2)} m³</td>
            <td style="padding: 8px; border: 1px solid #ddd; text-align: right; font-weight: bold;">${z.sheets} sheets (${z.packs} packs)</td>
          </tr>
        `
          )
          .join('')}
        <tr style="font-size: 11px; background-color: #fafafa; font-weight: bold;">
          <td style="padding: 8px; border: 1px solid #ddd;">Total Insulation</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">-</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${insulation.totalArea.toFixed(2)} m²</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${insulation.totalVolumeM3.toFixed(2)} m³</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${insulation.totalSheets} sheets (${insulation.totalPacks} packs)</td>
        </tr>
      </tbody>
    </table>
  `
      : '';

  return roofHtml + wallsHtml + insulationHtml;
}

function renderWallBlueprintBlock(
  wall: AnyWall,
  wallTitle: string,
  wallMembers: FramingMember[],
  floorHeight: number,
  floorLevel: number,
  getCutIdentifier: (nominal: string, length: number) => string,
  floorBaseY?: number
): string {
  const wallLength = getWallLength(wall);
  const svgStr = generateWallSVGString(
    wall,
    wallMembers,
    floorHeight,
    getCutIdentifier,
    floorLevel,
    true,
    `print-svg-${wall.id}`,
    floorBaseY
  );

  const wallGroups: Record<string, { nominal: string; role: string; length: number; count: number }> = {};
  wallMembers.forEach((m) => {
    const details = getWallMemberDetails(m, wall);
    const key = `${details.nominal}-${details.role}-${details.len.toFixed(3)}`;
    if (!wallGroups[key]) {
      wallGroups[key] = {
        nominal: details.nominal,
        role: details.role,
        length: details.len,
        count: 0,
      };
    }
    wallGroups[key].count++;
  });

  return `
    <div style="page-break-inside: avoid; border: 1px solid #ccc; padding: 16px; border-radius: 8px; margin-bottom: 24px; background-color: #fafafa;">
      <h4 style="margin-top: 0; color: #ff8c00; font-size: 14px; text-transform: uppercase;">${wallTitle} (Length: ${wallLength.toFixed(2)}m)</h4>
      <div style="display: flex; gap: 16px; flex-wrap: wrap;">
        <div style="flex: 1; min-width: 320px;">
          ${svgStr}
        </div>
        <div style="flex: 1; min-width: 280px;">
          <h5 style="margin-top: 0; margin-bottom: 8px; color: #666;">Member Cut List</h5>
          <table style="width: 100%; border-collapse: collapse; font-size: 11px;">
            <thead>
              <tr style="background-color: #e6e6e6;">
                <th style="padding: 6px; border: 1px solid #ddd;">ID</th>
                <th style="padding: 6px; border: 1px solid #ddd;">Nominal</th>
                <th style="padding: 6px; border: 1px solid #ddd;">Role</th>
                <th style="padding: 6px; text-align: right; border: 1px solid #ddd;">Len</th>
                <th style="padding: 6px; text-align: right; border: 1px solid #ddd;">Qty</th>
              </tr>
            </thead>
            <tbody>
              ${Object.values(wallGroups)
                .map((g) => {
                  const idNum = getCutIdentifier(g.nominal, g.length);
                  return `
                    <tr style="border-bottom: 1px solid #eee;">
                      <td style="padding: 6px; font-weight: bold; color: #ff8c00; border: 1px solid #ddd;">${idNum}</td>
                      <td style="padding: 6px; border: 1px solid #ddd;">${g.nominal}</td>
                      <td style="padding: 6px; font-weight: 600; border: 1px solid #ddd;">${g.role}</td>
                      <td style="padding: 6px; text-align: right; border: 1px solid #ddd;">${g.length.toFixed(2)}m</td>
                      <td style="padding: 6px; text-align: right; border: 1px solid #ddd;">${g.count}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

export function exportBlueprintToPrintWindow(
  state: ProjectState,
  framing: FramingMember[],
  lists: BlueprintExportLists,
  getCutIdentifier: (nominal: string, length: number) => string
): void {
  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    alert('Please allow popups to export the blueprint.');
    return;
  }

  const {
    dimensions: dim,
    foundation,
    wallLayers: layers,
    wallPreset,
    structuralConfig,
    floors: storeFloors,
  } = state;
  const { doorCount, windowCount } = countProjectOpenings(storeFloors);

  const floorsHtml = storeFloors
    .map((floor) => {
      const floorJoists = framing.filter(
        (m) => m.floorId === floor.id && !m.wallId && (m.type === 'joist' || m.type === 'header') && !m.id.startsWith('roof-')
      );

      let joistsTableHtml = '';
      if (floorJoists.length > 0) {
        const groups: Record<string, { nominal: string; length: number; count: number }> = {};
        floorJoists.forEach((j) => {
          const len = Math.max(j.size[0], j.size[1], j.size[2]);
          const nominal = j.id.includes('rim')
            ? 'Rim Joist'
            : j.id.includes('trimmer')
              ? 'Opening Trimmer'
              : j.id.includes('header')
                ? 'Stair Header'
                : j.id.includes('blocking')
                  ? 'Floor Blocking'
                  : 'Floor Joist';
          const key = `${nominal}-${len.toFixed(2)}`;
          if (!groups[key]) groups[key] = { nominal, length: len, count: 0 };
          groups[key].count++;
        });

        const floorJoistH = getFloorJoistHeightAtLevel(floor.level, storeFloors, state.roof, structuralConfig);
        const floorFrameSvg = generateFloorFramePlanSVG(
          state,
          floorJoists,
          floor.floorOpening,
          floorJoistH,
          getCutIdentifier,
          true,
          `print-floor-frame-${floor.id}`
        );

        joistsTableHtml = `
          <div style="page-break-inside: avoid; border: 1px solid #ccc; padding: 14px; border-radius: 8px; margin-bottom: 16px; background-color: #fafafa;">
            <h4 style="margin-top: 0; margin-bottom: 10px; color: #d46b00; font-size: 13px; text-transform: uppercase;">Floor Frame Plan & Joists List (${floorJoists.length} pcs)</h4>
            <div style="display: flex; gap: 16px; flex-wrap: wrap;">
              <div style="flex: 1; min-width: 300px;">
                ${floorFrameSvg}
              </div>
              <div style="flex: 1; min-width: 240px;">
                <table style="width: 100%; border-collapse: collapse;">
                  <thead>
                    <tr style="background-color: #f2f2f2; font-size: 11px;">
                      <th style="padding: 6px; text-align: left; border: 1px solid #ddd;">Role</th>
                      <th style="padding: 6px; text-align: right; border: 1px solid #ddd;">Length</th>
                      <th style="padding: 6px; text-align: right; border: 1px solid #ddd;">Quantity</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${Object.values(groups)
                      .map(
                        (g) => `
                      <tr style="border-bottom: 1px solid #eee; font-size: 11px;">
                        <td style="padding: 6px; border: 1px solid #ddd;">${g.nominal}</td>
                        <td style="padding: 6px; text-align: right; border: 1px solid #ddd;">${g.length.toFixed(2)}m</td>
                        <td style="padding: 6px; text-align: right; border: 1px solid #ddd;">${g.count}</td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        `;
      }

      const floorH = getFloorHeight(floor, dim);
      const floorBaseY = getFloorBaseElevation(state.floors, floor.level, dim, structuralConfig);

      const outerWallsHtml = floor.walls
        .map((wall) =>
          renderWallBlueprintBlock(
            wall,
            getWallDisplayTitle(wall.id),
            framing.filter((m) => m.floorId === floor.id && m.wallId === wall.id),
            floorH,
            floor.level,
            getCutIdentifier,
            floorBaseY
          )
        )
        .join('');

      const partitionWallsHtml = (floor.internalWalls || [])
        .map((wall, idx) =>
          renderWallBlueprintBlock(
            wall,
            `Partition Wall ${idx + 1}`,
            framing.filter((m) => m.floorId === floor.id && m.wallId === wall.id),
            floorH,
            floor.level,
            getCutIdentifier,
            floorBaseY
          )
        )
        .join('');

      return `
        <div style="border-top: 2px solid #333; padding-top: 16px; margin-top: 24px;">
          <h3 style="color: #222; text-transform: uppercase; margin-bottom: 8px; font-size: 16px;">
            ${floor.level === 0 ? 'Ground Floor Details' : `Floor ${floor.level + 1} Details`}
          </h3>
          ${joistsTableHtml}
          <h4 style="margin-top: 16px; margin-bottom: 12px; color: #444;">Outer Walls</h4>
          ${outerWallsHtml}
          ${(floor.internalWalls || []).length > 0 ? `
            <h4 style="margin-top: 16px; margin-bottom: 12px; color: #444;">Internal Partition Walls</h4>
            ${partitionWallsHtml}
          ` : ''}
        </div>
      `;
    })
    .join('');

  const roofMembers = framing.filter((m) => !m.floorId && !m.wallId && m.id.startsWith('roof-'));
  const roofFloorJoists = isRoofFloorEnabled(state.roof)
    ? framing.filter((m) => m.floorId === 'floor-roof')
    : [];
  let roofFloorHtml = '';
  if (roofFloorJoists.length > 0) {
    const rfGroups: Record<string, { nominal: string; length: number; count: number }> = {};
    roofFloorJoists.forEach((j) => {
      const len = Math.max(j.size[0], j.size[1], j.size[2]);
      const nominal = j.id.includes('rim')
        ? 'Rim Joist'
        : j.id.includes('trimmer')
          ? 'Opening Trimmer'
          : j.id.includes('header')
            ? 'Hatch Header'
            : j.id.includes('blocking')
              ? 'Floor Blocking'
              : 'Floor Joist';
      const key = `${nominal}-${len.toFixed(2)}`;
      if (!rfGroups[key]) rfGroups[key] = { nominal, length: len, count: 0 };
      rfGroups[key].count++;
    });
    const rfJoistH = getFloorJoistHeightAtLevel(storeFloors.length, storeFloors, state.roof, structuralConfig);
    const roofFloorSvg = generateFloorFramePlanSVG(
      state,
      roofFloorJoists,
      state.roof.roofOpening,
      rfJoistH,
      getCutIdentifier,
      true,
      'print-roof-floor-frame'
    );
    roofFloorHtml = `
      <div style="border-top: 2px solid #333; padding-top: 16px; margin-top: 24px; page-break-inside: avoid;">
        <h3 style="color: #222; text-transform: uppercase; margin-bottom: 10px; font-size: 16px;">Roof Floor Frame (Attic) — Top-Down Plan</h3>
        <div style="display: flex; gap: 16px; flex-wrap: wrap; border: 1px solid #ccc; padding: 14px; border-radius: 8px; background: #fafafa;">
          <div style="flex: 1; min-width: 300px;">
            ${roofFloorSvg}
          </div>
          <div style="flex: 1; min-width: 240px;">
            <table style="width: 100%; border-collapse: collapse;">
              <thead>
                <tr style="background-color: #f2f2f2; font-size: 11px;">
                  <th style="padding: 6px; text-align: left; border: 1px solid #ddd;">Role</th>
                  <th style="padding: 6px; text-align: right; border: 1px solid #ddd;">Length</th>
                  <th style="padding: 6px; text-align: right; border: 1px solid #ddd;">Quantity</th>
                </tr>
              </thead>
              <tbody>
                ${Object.values(rfGroups)
                  .map(
                    (g) => `
                  <tr style="border-bottom: 1px solid #eee; font-size: 11px;">
                    <td style="padding: 6px; border: 1px solid #ddd;">${g.nominal}</td>
                    <td style="padding: 6px; text-align: right; border: 1px solid #ddd;">${g.length.toFixed(2)}m</td>
                    <td style="padding: 6px; text-align: right; border: 1px solid #ddd;">${g.count}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  let roofHtml = '';
  if (roofMembers.length > 0) {
    const roofGroups: Record<string, { nominal: string; role: string; length: number; count: number }> = {};
    roofMembers.forEach((r) => {
      const len = Math.max(r.size[0], r.size[1], r.size[2]);
      const typeLabel = r.id.includes('ridge')
        ? 'Ridge Beam'
        : r.id.includes('blocking-overhang')
          ? 'Gable Overhang Blocking'
          : r.id.includes('blocking-eave')
            ? 'Eave Rafter Blocking'
            : r.id.includes('collar')
              ? 'Collar Tie'
              : r.id.includes('attic-stud')
                ? 'Attic Vertical Stud'
                : r.id.includes('attic-diag')
                  ? 'Attic Diagonal Brace'
                  : r.id.includes('chord')
                    ? 'Truss Bottom Chord'
                    : r.id.includes('monopitch-stud')
                      ? 'Monopitch Stud'
                      : r.id.includes('monopitch-diag')
                        ? 'Monopitch Diagonal'
                        : 'Rafter';
      const key = `2x6 (40x140mm)-${typeLabel}-${len.toFixed(2)}`;
      if (!roofGroups[key]) roofGroups[key] = { nominal: '2x6 (40x140mm)', role: typeLabel, length: len, count: 0 };
      roofGroups[key].count++;
    });

    const roofCutSummary = computeRoofCutSummary(state, roofMembers);
    const roofSectionSvg = generateRoofCrossSectionSVG(state, roofMembers, getCutIdentifier, true, 'print-roof-section');
    const roofPlanSvg = generateRoofPlanSVG(state, roofMembers, true, 'print-roof-plan');
    const rf = roofCutSummary.rafter;
    const diagRowsHtml = roofCutSummary.diagonals
      .map(
        (d) => `
          <tr style="border-bottom: 1px solid #eee; font-size: 11px;">
            <td style="padding: 6px 8px; font-weight: 600; border: 1px solid #ddd;">${d.label} (${d.count}×)</td>
            <td style="padding: 6px 8px; border: 1px solid #ddd;">Stock ${d.stockLength.toFixed(3)}m • Top ${d.topEdgeLength.toFixed(3)}m • Bottom ${d.bottomEdgeLength.toFixed(3)}m</td>
            <td style="padding: 6px 8px; border: 1px solid #ddd;">Stud ${d.studCutMitreDeg.toFixed(1)}° • ${d.topCutLabel} ${d.topCutMitreDeg.toFixed(1)}°</td>
          </tr>
        `
      )
      .join('');

    roofHtml = `
      <div style="border-top: 2px solid #333; padding-top: 16px; margin-top: 24px; page-break-inside: avoid;">
        <h3 style="color: #222; text-transform: uppercase; margin-bottom: 10px; font-size: 16px;">Roof Framing & Cut Details</h3>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 14px;">
          <div style="border: 1px solid #ccc; border-radius: 6px; padding: 10px; background: #fafafa;">
            <div style="font-size: 11px; font-weight: 700; color: #d46b00; margin-bottom: 6px; text-transform: uppercase;">Cross-Section & Rafter Cut Detail</div>
            ${roofSectionSvg}
          </div>
          <div style="border: 1px solid #ccc; border-radius: 6px; padding: 10px; background: #fafafa;">
            <div style="font-size: 11px; font-weight: 700; color: #d46b00; margin-bottom: 6px; text-transform: uppercase;">Top-Down Roof (Rafters & Blocking)</div>
            ${roofPlanSvg}
          </div>
        </div>
        <table style="width: 100%; border-collapse: collapse; border: 1px solid #ddd; margin-bottom: 14px;">
          <thead>
            <tr style="background-color: #f2f2f2; font-size: 11px;">
              <th style="padding: 6px 8px; text-align: left; border: 1px solid #ddd;">Cut Component</th>
              <th style="padding: 6px 8px; text-align: left; border: 1px solid #ddd;">Measurable Side / Stock Lengths</th>
              <th style="padding: 6px 8px; text-align: left; border: 1px solid #ddd;">Saw Cut Angles (from 90°)</th>
            </tr>
          </thead>
          <tbody>
            <tr style="border-bottom: 1px solid #eee; font-size: 11px;">
              <td style="padding: 6px 8px; font-weight: 600; border: 1px solid #ddd;">Rafter (2x6 • ${Math.round(rf.rafterThickness * 1000)}×${Math.round(rf.rafterHeight * 1000)}mm)</td>
              <td style="padding: 6px 8px; border: 1px solid #ddd;">Top/Bottom edge ${rf.edgeLength.toFixed(3)}m • Stock ${rf.stockLength.toFixed(3)}m • Setback ${(rf.plumbSetback * 100).toFixed(1)}cm • Cut face ${(rf.plumbFaceLength * 100).toFixed(1)}cm • Eave mark ${rf.eaveToWallEdge.toFixed(3)}m</td>
              <td style="padding: 6px 8px; border: 1px solid #ddd;">Plumb cut ${rf.plumbMitreDeg.toFixed(1)}° miter (${rf.plumbCornerDeg.toFixed(1)}° bevel)</td>
            </tr>
            ${diagRowsHtml}
          </tbody>
        </table>
        <table style="width: 100%; border-collapse: collapse; border: 1px solid #ddd;">
          <thead>
            <tr style="background-color: #f2f2f2; font-size: 11px;">
              <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Role</th>
              <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Nominal Dimension</th>
              <th style="padding: 8px; text-align: right; border: 1px solid #ddd;">Length</th>
              <th style="padding: 8px; text-align: right; border: 1px solid #ddd;">Quantity</th>
            </tr>
          </thead>
          <tbody>
            ${Object.values(roofGroups)
              .map(
                (g) => `
              <tr style="border-bottom: 1px solid #eee; font-size: 11px;">
                <td style="padding: 8px; font-weight: 600; border: 1px solid #ddd;">${g.role}</td>
                <td style="padding: 8px; border: 1px solid #ddd;">${g.nominal}</td>
                <td style="padding: 8px; text-align: right; border: 1px solid #ddd;">${g.length.toFixed(2)}m</td>
                <td style="padding: 8px; text-align: right; border: 1px solid #ddd;">${g.count}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Woodii Construction Blueprint: Project Take-off</title>
      <meta charset="utf-8" />
      <style>
        body {
          font-family: 'Inter', system-ui, sans-serif;
          color: #333;
          background-color: #fff;
          padding: 40px;
          max-width: 1000px;
          margin: 0 auto;
          line-height: 1.5;
        }
        h1, h2, h3, h4, h5 { font-family: system-ui, sans-serif; }
        table { width: 100%; border-collapse: collapse; margin-top: 8px; margin-bottom: 20px; }
        th { background-color: #f2f2f2; color: #333; font-weight: bold; padding: 8px; text-align: left; border: 1px solid #ddd; }
        td { padding: 8px; border: 1px solid #ddd; }
        @media print {
          body { padding: 20px; }
          .no-print { display: none !important; }
          .page-break { page-break-after: always; }
        }
      </style>
    </head>
    <body>
      <div class="no-print" style="background-color: #f5f5f5; border: 1px solid #ff8c00; border-radius: 8px; padding: 16px; margin-bottom: 30px; display: flex; justify-content: space-between; align-items: center;">
        <div>
          <h3 style="margin: 0; color: #ff8c00; text-transform: uppercase; font-size: 14px;">Print / PDF Blueprint Export</h3>
          <p style="margin: 4px 0 0 0; font-size: 12px; color: #666;">Choose "Save as PDF" in your print options destination to export a digital PDF blueprint.</p>
        </div>
        <button onclick="window.print()" style="padding: 10px 20px; background-color: #ff8c00; color: #000; border: none; border-radius: 6px; font-weight: bold; cursor: pointer;">
          🖨️ Print Blueprint / Save PDF
        </button>
      </div>

      <div style="border-bottom: 3px solid #ff8c00; padding-bottom: 10px; margin-bottom: 20px;">
        <h1 style="margin: 0; font-size: 26px; color: #111;">WOODII CONSTRUCTION BLUEPRINT</h1>
        <span style="font-size: 12px; color: #777;">Generated on: ${new Date().toLocaleDateString()}</span>
      </div>

      <section style="margin-bottom: 30px;">
        <h2 style="color: #222; text-transform: uppercase; font-size: 18px;">Global Building Specifications</h2>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; background-color: #fafafa; padding: 16px; border-radius: 8px; border: 1px solid #eaeaea; font-size: 13px;">
          <div><strong>Dimensions (Width x Depth):</strong> ${dim.width.toFixed(2)}m x ${dim.depth.toFixed(2)}m</div>
          <div><strong>Wall Height (per floor):</strong> ${dim.heightPerFloor.toFixed(2)}m</div>
          <div><strong>Foundation Type:</strong> ${foundation.type === 'slab' ? 'Concrete Slab' : 'Ground Screws Grid'}</div>
          <div><strong>Wall Layers Preset:</strong> ${wallPreset.toUpperCase().replace('_', ' ')}</div>
          <div><strong>Wall Thickness (Total):</strong> ${(layers.outer + layers.middle + layers.inner).toFixed(3)}m</div>
          <div><strong>Cladding (Outer/Middle/Inner):</strong> ${layers.outer * 1000}mm / ${layers.middle * 1000}mm / ${layers.inner * 1000}mm</div>
          <div><strong>Wall Staggered Blocking:</strong> ${structuralConfig.wallBlocking ? 'ENABLED' : 'DISABLED'}</div>
          <div><strong>Floor Joist Blocking:</strong> ${structuralConfig.floorBlocking ? 'ENABLED' : 'DISABLED'}</div>
        </div>
      </section>

      <section style="margin-bottom: 30px;">
        <h2 style="color: #222; text-transform: uppercase; font-size: 18px;">Consolidated Bill of Materials (BOM)</h2>
        <p style="font-size: 12px; color: #666; margin-top: -8px;">Total lumber take-offs needed for construction, grouped by assembly type.</p>
        ${generateHTMLTableForList(lists.foundationList, 'Foundation & Hardware')}
        ${generateHTMLTableForList(lists.floorList, 'Floor Framing')}
        ${generateHTMLTableForList(lists.wallList, 'Wall Framing')}
        ${generateHTMLTableForList(lists.roofList, 'Roof Framing')}
        <div style="background-color: #fafafa; padding: 12px; border-radius: 6px; border: 1px solid #eaeaea; font-size: 12px; margin-bottom: 20px;">
          <strong>Hardware & Count Summaries:</strong> Foundation: ${foundation.type === 'slab' ? 'Concrete Slab' : 'Ground Screws'} | Screws count: ${framing.filter((m) => m.type === 'screw').length} screws | Doors: ${doorCount} | Windows: ${windowCount}
        </div>
        ${generateHTMLTableForCovers(state)}
      </section>

      <div class="page-break"></div>

      <section style="margin-bottom: 30px;">
        <h2 style="color: #222; text-transform: uppercase; font-size: 18px; margin-bottom: 16px;">Detailed Floor & Wall Assembly Blueprint</h2>
        ${floorsHtml}
      </section>

      ${roofFloorHtml}
      ${roofHtml}
    </body>
    </html>
  `;

  printWindow.document.write(htmlContent);
  printWindow.document.close();
}

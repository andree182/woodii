import { useShallow } from 'zustand/react/shallow';
import { useProjectStore } from '../../../store';
import { useCoversBOM } from '../../../utils/useFraming';
import {
  getFlashingMaterialLabel,
  getGutterMaterialLabel,
  getInsulationLabel,
  getSheetingLabel,
  getSideCoverLabel,
  resolveRoofCovers,
} from '../../../utils/wallGeometry';

export default function CoversInstallationPlan() {
  const { topCover, wallCovers, rawRoofCovers, roofType } = useProjectStore(
    useShallow((state) => ({
      topCover: state.topCover,
      wallCovers: state.wallCovers,
      rawRoofCovers: state.roofCovers,
      roofType: state.roof.type,
    }))
  );
  const coversBOM = useCoversBOM();

  const { roof, walls, insulation, flashing, gutters, totals } = coversBOM;
  const roofCovers = resolveRoofCovers(rawRoofCovers);
  const hasAnyRoofTrim =
    roofCovers.soffitMaterial !== 'none' ||
    roofCovers.fasciaMaterial !== 'none' ||
    roofCovers.gableMaterial !== 'none' ||
    flashing.material !== 'none' ||
    gutters.material !== 'none';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      
      {/* 1. Summary Totals */}
      <div style={{
        backgroundColor: '#1a1a1a',
        padding: '12px',
        borderRadius: '6px',
        border: '1px solid #333',
        fontSize: '11px',
        color: '#ccc',
        display: 'flex',
        flexDirection: 'column',
        gap: '6px'
      }}>
        <h4 style={{ margin: '0 0 4px 0', color: '#ff8c00', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700 }}>
          CONSOLIDATED MATERIAL TOTALS
        </h4>
        {topCover.sheetingMaterial !== 'none' && (
          <div><strong>Roof Sheeting:</strong> {totals.roofSheetingSheets} sheets of {getSheetingLabel(topCover.sheetingMaterial)} ({topCover.sheetingThickness * 1000}mm)</div>
        )}
        <div>
          <strong>Roof Top Cover:</strong> {topCover.material === 'shingles' ? `${totals.roofShinglesCount} Shingles` : topCover.material === 'tiles' ? `${totals.roofTilesCount} Tiles` : `${totals.roofPlatesCount} Aluminum Plates`} ({topCover.width}x{topCover.height}m)
        </div>

        {hasAnyRoofTrim && (
          <div style={{ borderTop: '1px solid #2a2a2a', marginTop: '4px', paddingTop: '4px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
            {roofCovers.soffitMaterial !== 'none' && (
              <div><strong>Roof Soffit:</strong> {totals.soffitPieces} boards of length 4.0m ({totals.soffitMeters.toFixed(1)}m total)</div>
            )}
            {roofCovers.fasciaMaterial !== 'none' && (
              <div><strong>Eaves Fascia:</strong> {totals.fasciaPieces} boards of length 4.0m ({totals.fasciaMeters.toFixed(1)}m total)</div>
            )}
            {roofCovers.gableMaterial !== 'none' && (
              <div><strong>Gable Wind Board:</strong> {totals.gablePieces} boards of length 4.0m ({totals.gableMeters.toFixed(1)}m total)</div>
            )}
            {flashing.material !== 'none' && (
              <div>
                <strong>Roof Flashing ({getFlashingMaterialLabel(flashing.material)}):</strong>{' '}
                {flashing.totalPieces} pcs of {flashing.pieceLength.toFixed(1)}m ({flashing.totalPurchasedMeters.toFixed(1)}m purchased; {flashing.totalNetMeters.toFixed(1)}m net + {flashing.totalOverlapMeters.toFixed(2)}m across {flashing.overlapJoints} overlap joints @ {(flashing.overlap * 1000).toFixed(0)}mm)
              </div>
            )}
            {gutters.material !== 'none' && (
              <div>
                <strong>Rain Gutters ({getGutterMaterialLabel(gutters.material)}):</strong>{' '}
                {gutters.gutterSections} × {gutters.gutterSectionLength.toFixed(1)}m troughs ({gutters.gutterMeters.toFixed(1)}m, Ø{(gutters.gutterDiameter * 1000).toFixed(0)}mm) · {gutters.downspoutPieces} downspout pipes ({gutters.downspoutMeters.toFixed(1)}m, Ø{(gutters.downspoutDiameter * 1000).toFixed(0)}mm)
              </div>
            )}
          </div>
        )}
        
        {wallCovers.external.material !== 'none' && (
          <div style={{ borderTop: '1px solid #2a2a2a', marginTop: '4px', paddingTop: '4px' }}>
            <strong>Wall Ext. Cladding:</strong>{' '}
            {wallCovers.external.material === 'rhombus' || wallCovers.external.material === 'decking'
              ? `${totals.externalCladdingPieces} boards of length ${wallCovers.external.length}m (${totals.externalCladdingMeters.toFixed(1)}m total)`
              : `${totals.externalOSBSheets} sheets of ${getSideCoverLabel(wallCovers.external.material)}`}
          </div>
        )}

        {wallCovers.internal.material !== 'none' && (
          <div style={{ borderTop: '1px solid #2a2a2a', marginTop: '4px', paddingTop: '4px' }}>
            <strong>Wall Int. Lining:</strong>{' '}
            {wallCovers.internal.material === 'decking'
              ? `${totals.internalCladdingPieces} boards of length ${wallCovers.internal.length}m (${totals.internalCladdingMeters.toFixed(1)}m total)`
              : wallCovers.internal.material === 'plasterboard'
                ? `${totals.internalPlasterboardSheets} Plasterboard sheets`
                : `${totals.internalOSBSheets} OSB sheets`}
          </div>
        )}

        {insulation.material !== 'none' && insulation.zones.length > 0 && (
          <div style={{ borderTop: '1px solid #2a2a2a', marginTop: '4px', paddingTop: '4px' }}>
            <strong>Insulation ({getInsulationLabel(insulation.material)}):</strong>{' '}
            {totals.insulationSheets} sheets ({totals.insulationPacks} packs) · {totals.insulationArea.toFixed(2)} m² · {totals.insulationVolumeM3.toFixed(2)} m³
          </div>
        )}
      </div>

      {/* 1.5 Thermal & Acoustic Insulation Plan */}
      {insulation.material !== 'none' && insulation.zones.length > 0 && (
        <section style={{ backgroundColor: '#1e1e1e', padding: '12px', borderRadius: '6px', border: '1px solid #333' }}>
          <h4 style={{ margin: '0 0 8px 0', fontSize: '11px', color: '#ff8c00', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700 }}>
            Insulation Plan ({getInsulationLabel(insulation.material)})
          </h4>
          <div style={{ fontSize: '10px', color: '#888', marginBottom: '8px' }}>
            Sheet size: {(insulation.sheetLength * 1000).toFixed(0)}×{(insulation.sheetWidth * 1000).toFixed(0)}mm ({insulation.sheetArea.toFixed(2)} m²/sheet, {insulation.sheetsPerPack} pcs/pack, incl. 5% waste)
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '11px', color: '#ccc' }}>
            {insulation.zones.map((z) => (
              <div key={z.zone} style={{ borderTop: '1px solid #2a2a2a', paddingTop: '6px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#fff', fontWeight: 600 }}>
                  <span>{z.zone}</span>
                  <span style={{ color: '#ff8c00' }}>{z.thicknessMm} mm</span>
                </div>
                <div style={{ color: '#aaa', fontSize: '10px', marginTop: '2px' }}>
                  Area: {z.netArea.toFixed(2)} m² · <strong>{z.sheets} sheets</strong> ({z.packs} packs) · {z.volumeM3.toFixed(2)} m³
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 2. Roof Cover Section */}
      <section style={{ backgroundColor: '#1e1e1e', padding: '12px', borderRadius: '6px', border: '1px solid #333' }}>
        <h4 style={{ margin: '0 0 10px 0', fontSize: '11px', color: '#ff8c00', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700 }}>
          Roof Covering Plan
        </h4>
        <div style={{ fontSize: '11px', display: 'flex', flexDirection: 'column', gap: '8px', color: '#ccc' }}>
          <div>Roof Surface Area: <strong style={{ color: '#fff' }}>{roof.roofArea.toFixed(2)} m²</strong></div>
          {topCover.sheetingMaterial !== 'none' && (
            <div style={{ borderTop: '1px solid #2a2a2a', paddingTop: '6px' }}>
              <strong>Sheeting Installation:</strong>
              <div style={{ color: '#aaa', marginTop: '2px' }}>
                Lay {totals.roofSheetingSheets} panels of {getSheetingLabel(topCover.sheetingMaterial)} ({topCover.sheetingThickness * 1000}mm thickness) flush across rafters.
              </div>
            </div>
          )}
          <div style={{ borderTop: '1px solid #2a2a2a', paddingTop: '6px' }}>
            <strong>Top Cover Laying Guide ({topCover.material.toUpperCase()}):</strong>
            <div style={{ color: '#aaa', marginTop: '2px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <div>• Total Quantity: <strong style={{ color: '#fff' }}>{roof.topCoverPieces} pieces</strong></div>
              <div>• Exposure Size: {topCover.visibleWidth}m (width) x {topCover.visibleHeight}m (exposure overlap)</div>
              <div>• Row structure: <strong style={{ color: '#fff' }}>{roof.rowsCount} rows</strong>, laying <strong style={{ color: '#fff' }}>{roof.piecesPerRow} pieces</strong> horizontally per row.</div>
            </div>
          </div>
          {hasAnyRoofTrim && (
            <div style={{ borderTop: '1px solid #2a2a2a', paddingTop: '6px' }}>
              <strong>Overhangs, Flashing &amp; Gutters Installation:</strong>
              <div style={{ color: '#aaa', marginTop: '2px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                {roofCovers.soffitMaterial !== 'none' && (
                  <div>• Soffit bottom covers: Lay {totals.soffitPieces} boards ({totals.soffitMeters.toFixed(1)}m total) under eaves &amp; gable overhangs.</div>
                )}
                {roofCovers.fasciaMaterial !== 'none' && (
                  <div>• Eaves Fascia boards: Install {totals.fasciaPieces} boards ({totals.fasciaMeters.toFixed(1)}m total) along the eave ends of rafters.</div>
                )}
                {roofCovers.gableMaterial !== 'none' && (
                  <div>• Gable Wind boards: Install {totals.gablePieces} boards ({totals.gableMeters.toFixed(1)}m total) along the slanted pitch gable edges.</div>
                )}
                {flashing.material !== 'none' && (
                  <div>
                    • Metal Roof Flashing ({getFlashingMaterialLabel(flashing.material)}, {(flashing.width * 1000).toFixed(0)}mm strip, {(flashing.overlap * 1000).toFixed(0)}mm lap):{' '}
                    Install <strong style={{ color: '#fff' }}>{flashing.eavePieces} pcs L-profile</strong> drip-edge along eaves/gutters ({flashing.eaveNetMeters.toFixed(1)}m net) and{' '}
                    <strong style={{ color: '#fff' }}>{flashing.gablePieces} pcs T-profile</strong> water-stop along gable sides{roofType === 'flat' ? ' & high edge' : ''} ({flashing.gableNetMeters.toFixed(1)}m net) — total{' '}
                    <strong style={{ color: '#fff' }}>{flashing.totalPieces} pcs × {flashing.pieceLength.toFixed(1)}m</strong> ({flashing.totalPurchasedMeters.toFixed(1)}m).
                  </div>
                )}
                {gutters.material !== 'none' && (
                  <>
                    <div>
                      • Rain Gutters ({getGutterMaterialLabel(gutters.material)}, Ø{(gutters.gutterDiameter * 1000).toFixed(0)}mm, {gutters.gutterRuns} {gutters.gutterRuns === 1 ? 'eave run' : 'eave runs'}):{' '}
                      <strong style={{ color: '#fff' }}>{gutters.gutterSections} sections × {gutters.gutterSectionLength.toFixed(1)}m</strong> ({gutters.gutterMeters.toFixed(1)}m),{' '}
                      <strong style={{ color: '#fff' }}>{gutters.gutterBrackets} hooks/brackets</strong> (≤600mm spacing),{' '}
                      <strong style={{ color: '#fff' }}>{gutters.endCaps} end caps</strong>,{' '}
                      <strong style={{ color: '#fff' }}>{gutters.outlets} drop outlets</strong>
                      {gutters.gutterConnectors > 0 ? `, ${gutters.gutterConnectors} union connectors` : ''}.
                    </div>
                    <div>
                      • Downspouts (Ø{(gutters.downspoutDiameter * 1000).toFixed(0)}mm, {gutters.downspoutCount} {gutters.downspoutCount === 1 ? 'stack' : 'stacks'}):{' '}
                      <strong style={{ color: '#fff' }}>{gutters.downspoutPieces} pipe lengths × {gutters.gutterSectionLength.toFixed(1)}m</strong> ({gutters.downspoutMeters.toFixed(1)}m required),{' '}
                      <strong style={{ color: '#fff' }}>{gutters.downspoutElbows} elbows/shoes</strong>,{' '}
                      <strong style={{ color: '#fff' }}>{gutters.downspoutClamps} wall pipe clamps</strong>.
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 3. Wall Assembly Installation Details */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <h4 style={{ margin: '0', fontSize: '11px', color: '#ff8c00', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700 }}>
          Wall Sheathing & Cladding Details
        </h4>
        {walls.map((w, idx) => (
          <div key={idx} style={{
            backgroundColor: '#1e1e1e',
            border: '1px solid #333',
            borderRadius: '6px',
            padding: '10px',
            fontSize: '11px',
            color: '#ccc',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px'
          }}>
            <div style={{ fontWeight: 600, color: '#fff', fontSize: '11px', borderBottom: '1px solid #2a2a2a', paddingBottom: '4px' }}>
              {w.wallTitle}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', color: '#aaa' }}>
              <div>Wall Gross Area: {w.grossArea.toFixed(2)}m²</div>
              <div>Openings Deduction: {w.openingsArea.toFixed(2)}m²</div>
            </div>
            <div style={{ fontWeight: 600, color: '#ff8c00' }}>
              Net Coverage Area: {w.netArea.toFixed(2)}m²
            </div>

            {/* External Cover details */}
            {w.external.material !== 'none' && (
              <div style={{ borderTop: '1px solid #2a2a2a', paddingTop: '4px', marginTop: '4px' }}>
                <span style={{ color: '#888' }}>Ext. Cladding:</span> <strong style={{ color: '#eee' }}>{getSideCoverLabel(w.external.material)}</strong>
                <div style={{ color: '#aaa', marginTop: '2px' }}>
                  {w.external.material === 'rhombus' || w.external.material === 'decking'
                    ? `Requires ${w.external.linearMeters.toFixed(1)}m of boards (${w.external.piecesCount} pcs of length ${wallCovers.external.length}m)`
                    : `Requires ${w.external.piecesCount} sheets`}
                </div>
              </div>
            )}

            {/* Internal Lining details */}
            {w.internal.material !== 'none' && (
              <div style={{ borderTop: '1px solid #2a2a2a', paddingTop: '4px', marginTop: '4px' }}>
                <span style={{ color: '#888' }}>Int. Lining:</span> <strong style={{ color: '#eee' }}>{getSideCoverLabel(w.internal.material)}</strong>
                <div style={{ color: '#aaa', marginTop: '2px' }}>
                  {w.internal.material === 'decking'
                    ? `Requires ${w.internal.linearMeters.toFixed(1)}m of boards (${w.internal.piecesCount} pcs of length ${wallCovers.internal.length}m)`
                    : `Requires ${w.internal.piecesCount} sheets`}
                </div>
              </div>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}

# Woodii 3D House Designer

**Woodii** is a web-based 3D workspace and construction plan compiler for timber-frame buildings (garden cabins, sheds, playhouses, tiny houses, and multi-story houses).

See it in action at https://andree182.github.io/woodii/

Design buildings parametrically in 3D, recalculate full structural framing (studs, double plates, floor/attic joists, rafters, trusses, and ground screws) in real time, and export print-ready blueprints with cut lists, annotated 2D SVG drawings, and a consolidated Bill of Materials (BOM).

---

## Key Features

### 1. Viewport & Inspection Modes
* **Cameras:** Orbit 3D, Orthographic Top-Down (centered on active floor for partition layout), and First-Person Walking (`WASD`/Arrows).
* **Display Modes:** `Solid`, `See-Through` (with temporary `1/4` opacity on hovered walls and roof sections), `Sheathing` (individual cladding boards, OSB panels, shingles, trims, flashing, and gutters), and `Studs Only`.
* **Sample Templates & Persistence:** Built-in demos (garden shed, 5×3.5m & 3.5×5m flat/saddle cabins, 5×3m tiny house with 2m sleeping loft, 6×6m 2-story house with inner rooms, playhouse), JSON Save/Load, and `localStorage` persistence.

### 2. Structural Framing & Roof Engine
* **Floors & Foundations:** Configurable per-floor heights (down to `0.3m`) and per-floor joist heights (including attic/roof floor), slab or ground-screw (`80×800mm`) grids, stairwell/attic floor openings with stairs, and staggered floor/wall blocking.
* **Wall Framing:** Californian 3-stud corners, interlocking double top plates, diffusion-open / diffusion-closed / custom wall layers, and rotatable internal partition walls (`22.5°` snap) with draggable doors, windows, and openings + live 3D dimension guides.
* **Roof Construction:** Saddle (`collar_tie`, `attic`, `sturdy_attic`) and flat (`empty`, `monopitch`) truss styles, independent eave/gable overhangs with ladder & eave blocking, optional attic ceiling floor (`hasRoofFloor`), overlapped metal roof flashing ("T" water-stop on sides/flat top, "L" drip-edge over eaves), and rain gutters with downspouts.

### 3. Blueprints, Drawings & BOM
* **2D Vector Drawings:** Wall-by-wall framing plans, per-floor & attic floor frame top-down plans, and roof cross-section + top-down plans with exact cut angles and rafter/brace edge lengths.
* **Material Take-Off:** Consolidated lumber cut lists, sheathing/cladding/roofing counts, roof flashing (with overlap allowance), rain gutter & downspout fittings, and thermal/acoustic insulation schedules, plus one-click multi-page Print/PDF export.

---

## Architecture (Non-Obvious Decisions & Invariants)

* **Single-source roof envelope (`computeRoofEnvelope` in `src/utils/framing/roofGenerator.ts`):** Eave bounds, fascia offset, shingle base height, and rain gutter coordinates are derived once and shared by `solid` and `sheathing` views (with fascia and gable trim rendered in both), guaranteeing roof dimensions and gutter positions never shift between view modes.
* **Elevation & foundation origin:** Ground-floor joists sit strictly above grade on `[0, groundJoistH]` with ground screws directly underneath on `[-0.80, 0]`. `FloorRenderer` always renders the level-0 floor slab in `solid`/`seeThrough` modes regardless of foundation type so ground-screw buildings sit flush on `Y = 0` rather than floating.
* **Floor opening ownership & Z-axis flip:** `floor.floorOpening` cuts the slab and joists of that floor itself (and renders stairs rising from `level - 1` when `level > 0`), so a 2nd-floor staircase lives on `floor-1`, not `floor-0`. Because horizontal floor/roof slab meshes are rotated `-π/2` around X (`shape +Y → world -Z`), 2D `Shape` hole cutouts negate `opening.z` to stay aligned with joist framing and stairs.
* **Mitered framing via 2D half-plane clipping:** Diagonal truss braces (`sturdy_attic`, `monopitch`) populate `FramingMember.profilePoints` via `buildMiteredDiagonal` rather than axis-aligned boxes, yielding flush single-cut miter joints at vertical studs and deep rafter laps without protruding past the roof surface.
* **Hole-free sheathing cutouts (`subtractOpeningsFromRect` + `clipRectToRoofPlanes`):** Narrow horizontal cladding boards passing across windows/doors cannot use `Shape.holes` because boundary-touching holes break Three.js `earcut` triangulation and draw bands across openings. Every board/panel is first split into disjoint solid sub-rectangles around openings, then half-plane clipped against sloped roof planes.
* **Z-fighting & transparency sorting:**
  * Wall/gable sheathing panels are nudged `±1.5mm` off coplanar timber faces while framing uses `polygonOffset`; `sheathing` mode skips solid floor slabs over joists.
  * Shingle rows (`computeShingleRows`) use a bounded alternating `0.5mm` stagger (`(r % 2) * 0.0005`) instead of a cumulative per-row lift, keeping wide low-pitch flat roofs strictly parallel to the rafters.
  * Solid/see-through roof slopes use midpoint-centered extruded prisms (`createCenteredSlopeShape`) with `FrontSide` rendering so Three.js transparent sorting does not invert front/back slope opacity.
* **Internal wall opening hit-testing:** Partition opening frames sit in an outer raycast envelope (`+0.08m`) proud of the wall drag plane (`+0.01m`) with a top-down drag fallback so doors/passages stay grabbable instead of being occluded by the partition body.
* **BOM tagging, flashing math & safe state loading:**
  * All floor and attic joists carry an explicit `floorId` (`floor-0`, …, `floor-roof`) so floor framing is cleanly separated from roof framing in cut lists and floor frame drawings.
  * Flashing pieces are computed per continuous edge using `calculateOverlappedPieces(runLength, pieceLength, overlap)` (90°-rotated "T" water-stop on gable sides and flat-roof high edge; "L" drip-edge over gutters).
  * `resolveRoofCovers` and `loadProject` merge onto `DEFAULT_ROOF_COVERS` / `INITIAL_PROJECT_STATE` so older `localStorage` JSONs remain compatible and switching templates never leaks stale roof settings.
* **Lightweight test runner:** `npm test` runs `scripts/run-tests.mjs` (esbuild bundling + `node --input-type=module`) to stay fast and Node 18 compatible without heavy test runner dependencies.

---

## Technology Stack

* **Core:** React 18, TypeScript, Vite
* **3D Rendering:** Three.js, React Three Fiber (`@react-three/fiber`), `@react-three/drei`
* **State Management:** Zustand with `localStorage` persistence
* **Plans & Tests:** SVG vector blueprint generators, custom framing engine, esbuild test runner

---

## Getting Started

```bash
npm install
npm run dev      # Local development server
npm test         # Run framing, geometry, BOM & drawing tests
npm run lint     # ESLint check
npm run build    # Type-check & production bundle
```

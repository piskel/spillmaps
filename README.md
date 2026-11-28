# Spillmaps

Design 3D-printable coasters from real terrain. Pick any place on Earth, and Spillmaps turns its elevation, water and streets into a coaster you can export as a multicolour 3MF or a single-colour STL.

Everything runs in the browser: there is no backend, and the built app is a static site.

## Features

- **Location**: search for a place, type coordinates, or drag and zoom a map under a coaster-shaped frame. What is inside the frame is what ends up on the coaster.
- **Shape**: round, square (with adjustable corner radius) or hexagon, with size, base thickness, and rim width and height.
- **Terrain**: relief height, smoothing, and optional stepped terraces.
- **Water and streets**: both on by default. Street detail adapts to the map scale, or can be set by hand. Streets can be raised, flush or sunk.
- **Text**: a banner across the bottom or text on the rim (curved on round coasters), in four fonts, raised, flush or engraved. The second line defaults to the coordinates.
- **Colours**: 1 to 4 filaments. Land, water, streets, rim and text are each assigned to one of them.
- **Export**: a 3MF with one part per colour, grouped as a single object, or a single-colour STL.
- **Shareable designs**: every setting is stored in the URL, so a link reopens the same coaster.

## Getting started

Requires [Node.js](https://nodejs.org) 20 or newer.

```sh
npm install
npm run dev
```

Then open http://localhost:5173.

| Command | What it does |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Type-check and build the static site into `dist/` |
| `npm run preview` | Serve the built site locally |
| `npm run typecheck` | Type-check only |

The build uses relative paths, so `dist/` can be hosted from any folder on any static host.

## Printing

- In the slicer, the 3MF loads as one object made of several parts, named `Colour 1 #F2EFE8`, `Colour 2 #1F3A5F` and so on. Assign a filament to each part.
- The land colour forms the whole body of the coaster. Every other colour is inlaid from the surface down to the "Colour depth" setting (0.6 mm by default), so only the top layers need filament changes.
- The exported model uses a grid of about 0.2 mm on a 100 mm coaster, which is finer than a 0.4 mm nozzle can resolve.
- Relief is stretched to fill the relief height you set, capped at 12× vertical exaggeration so that flat places stay flat instead of turning noise into hills. The preview shows the actual exaggeration.

The 3MF export is checked for watertight geometry and has been printed successfully on a Bambu Lab P1S with AMS.

## How it works

1. **Data**: elevation tiles and vector map tiles are fetched for the framed area and cached in memory.
2. **Classification**: the coaster is a grid of square cells. Each cell is classified as land, water, street, rim, banner or text. The outline, rim and banner come from exact distance functions; water, streets and text are drawn on a 2D canvas and read back.
3. **Smooth outlines**: grid vertices near a boundary are moved onto the true outline (a surface-nets step), so edges, shorelines and letters are smooth rather than stair-stepped.
4. **Meshing**: every cell is a vertical column with its own top and bottom heights. Walls close the gaps wherever neighbouring columns differ, which keeps each body watertight.
5. **Colours**: the body is lowered under every other colour, and each of those becomes its own body sitting in the resulting pocket. Adjacent bodies share identical faces.

### Project layout

```
src/
  App.tsx              state, data loading, export
  types.ts             all coaster settings, defaults, URL encoding
  components/
    Controls.tsx       the settings sidebar
    MapPicker.tsx      map with the coaster frame
    Preview.tsx        3D preview
    Search.tsx         place search
    ui.tsx             sliders, toggles and other small controls
  lib/
    model.ts           builds the coaster bodies from settings and map data
    mesh.ts            turns the column grid into a closed triangle mesh
    export.ts          3MF and STL writers
    terrain.ts         elevation tile loading and sampling
    vector.ts          streets and water from vector tiles
    shape.ts           coaster outlines
    geo.ts             map projection helpers
```

In development, `window.__spill.check()` in the browser console rebuilds the current design at export resolution and reports the triangle count and number of open edges per body (0 means watertight).

## Data sources

| Data | Source |
|---|---|
| Elevation | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on AWS (Terrarium format) |
| Streets, water and the background map | [OpenFreeMap](https://openfreemap.org), from [OpenStreetMap](https://www.openstreetmap.org/copyright) data via the OpenMapTiles schema |
| Place search | [Photon](https://photon.komoot.io) by Komoot, also based on OpenStreetMap |

These are free public services called directly from the browser, with no API keys. Map data is © OpenStreetMap contributors. If the app is ever made public, check each service's usage policy and attribution requirements first.

## Built with

[Vite](https://vite.dev), [React](https://react.dev), TypeScript, [MapLibre GL JS](https://maplibre.org) for the map and [three.js](https://threejs.org) for the 3D preview.

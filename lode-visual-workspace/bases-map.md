# Bases Map

Plot notes from a saved or embedded Base on an offline world map. Filters, sorting, limits, and calculated columns come from the Base. Select a marker or an entry in **Places** to see the view’s properties, then choose **Open note** to open the source or **Copy coordinates** to copy its latitude and longitude.

## Set up a map

1. Enable **Visual Workspace** under **Settings → Official plugins**. On older hosts, replace `lode-tools.bases-map:map` in both `type` and `pluginOptions` with `lode-tools.visual-workspace:map` before disabling the standalone plugin.
2. Add coordinates to notes as a string like `"45.52, -122.68"` or a two-item YAML list in latitude, longitude order. You can also combine separate fields in a formula like `[latitude, longitude]`.
3. Open a Base and choose **Add view → Map**. Add the coordinates property or formula to the view’s columns, then select it as **Marker coordinates property**. The default is `note.coordinates`.
4. Add any properties you want to see when selecting a marker. **Marker title property** defaults to `file.name`. **Marker color property** can read CSS color names, hex colors, or RGB colors. Both settings use columns from the view.

The map fits the places on first load. Set **Initial center** to start at specific coordinates and **Initial zoom** (1–32) to start at a fixed scale. Leave zoom at `0` to fit the results. **Fit places** always fits the current results. Turn on **Open the Places list by default** to make the note list immediately visible. Use the zoom controls, drag to pan, or focus the map and use the arrow keys and **+** or **-**. Use **Places** to find individual notes, including notes that share coordinates. A view can plot up to 5,000 results. The bundled basemap shows coastlines at world scale.

```yaml
filters: '!coordinates.isEmpty()'
views:
  - type: lode-tools.visual-workspace:map
    name: Field sites
    order: [file.name, note.coordinates, note.region, note.color]
    pluginOptions:
      lode-tools.visual-workspace:map:
        coordinates: note.coordinates
        color: note.color
        height: 420
```

## Build

Run `npm ci`, `npm test`, and `npm run build` in this directory using Node.js 22. The packaged plugin and its catalog entry are written to `dist/`.

Made with [Natural Earth public-domain land data](https://www.naturalearthdata.com/downloads/110m-physical-vectors/). The package includes a projected and rounded version of the 1:110m land polygons from [Natural Earth v5.1.2](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_110m_land.geojson).

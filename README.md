# Econ Diagrams

A minimal editor for IB-style economics diagrams: axes, lines, curves, points with
axis markers, shaded and labelled areas, and export to PNG / JPG / WebP / SVG / PDF.

## Run locally

```bash
npm install
npm run dev
```

## Deploy to Google Cloud Run

The site is fully static; the Dockerfile builds it and serves it with nginx on port 8080.

```bash
gcloud run deploy econ-diagrams --source . --region europe-north1 --allow-unauthenticated
```

## Handy things

- `P_1` → P₁, `x^2` → x², `Q_{d 1}` for a multi-character group.
- The Point tool snaps to intersections and labels both axes; drag any label to move it.
- Fill (F) shades a closed region; Shaded area (G) lets you click the corners yourself.
- Diagrams autosave in the browser; Save / Open keep them as `.json` files.

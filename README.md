<div align="center">

<a href="https://econ.artem.love"><img src="public/og.png" alt="Econ Diagrams — draw, learn and export IB Economics diagrams" width="720"></a>

# Econ Diagrams

**Draw any IB Economics diagram in your browser.**<br>
120 ready-made syllabus diagrams, practice that marks your drawing, and clean export. Free, nothing to install.

### [econ.artem.love →](https://econ.artem.love)

</div>

<br>

![The editor with a negative externality of production diagram](docs/editor.png)

## What it does

| | |
|---|---|
| **Draw** | Axes, lines, curves, points that drop dashed lines to both axes, text, shapes and freehand. Everything snaps to the grid and to intersections. |
| **Start from the syllabus** | 120 diagrams sorted by IB unit, from the PPC to the J-curve. Search, click, edit. |
| **Shade and label** | Fill any closed region with one click, then label it on the area, with a pointer, or in a colour key. Write `P_1` for P₁ and `x^2` for x². |
| **Learn** | Practice questions by unit and topic. Draw the diagram and get it marked against a model answer, or work through calculations. |
| **Export** | PNG, JPG, WebP, SVG or PDF, sized for notes, an IA or slides. |
| **Keep your work** | Diagrams save in the browser automatically; Save and Open keep them as `.json` files. |

![The diagram library, searched for "negative externality"](docs/library.png)

## Shortcuts

| | |
|---|---|
| Tools | `V` `H` `A` `L` `C` `W` `P` `T` `R` `O` `G` `F` `D` `E` |
| Diagram library | `N` |
| Edit a label | double-click or `Enter` |
| Straight angles and squares | hold `Shift` |
| Magnet on / off | `M` |
| Group / ungroup | `⌘G` / `⇧⌘G` |
| Duplicate | `⌘D` |
| Undo / redo | `⌘Z` / `⇧⌘Z` |
| Export | `⌘E` |

The `?` button in the app lists the rest.

## Not strictly syllabus

Made with the app:

<p>
<img src="memes/1-sleep-vs-grades.png" alt="A joke diagram of sleep against grades" width="32%">
<img src="memes/3-price-ceiling.png" alt="A joke price ceiling diagram" width="32%">
<img src="memes/5-business-cycle.png" alt="A joke business cycle diagram" width="32%">
</p>

## Run it locally

```bash
npm install
npm run dev
```

It is a static site: Vite, TypeScript and SVG, with no framework and no backend. `npm run build` writes it to `dist`.

## Deploy

The Dockerfile builds the site and serves it with nginx on port 8080, which is what Google Cloud Run expects:

```bash
gcloud run deploy econ-diagrams --source . --region europe-west1 --allow-unauthenticated
```

## Where things are

| | |
|---|---|
| `src/main.ts` | canvas, tools, pointer handling |
| `src/render.ts` | turns shapes into SVG |
| `src/templates.ts` | the 120 syllabus diagrams |
| `src/learn/` | practice questions and marking |
| `src/exporter.ts` | PNG, SVG and PDF export |
| `promo/` | scripts that make the banner, video and README pictures |

---

<div align="center">

If it saved you time, a ⭐ helps other IB students find it.

</div>

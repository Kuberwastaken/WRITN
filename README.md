[![WRITN, drawn in eight of the twenty live materials](docs/writing.webp)](https://kuber.studio/WRITN/)

# WRITN

Type a word. Pull its middle up by the roots. Turn the strokes into a wreath, a length of coiled tubing, or a newspaper halftone. Change the word and the same drawing rules apply to the new letters.

**[Playground](https://kuber.studio/WRITN/)** · [Teach a typeface](https://kuber.studio/WRITN/teach/) · [Neural lab](https://kuber.studio/WRITN/lab.html) · [Technical specification](https://kuber.studio/WRITN/spec.html)

## Twenty ways to write

[![Twenty WRITN specimens from Helix to Flux](docs/collection.png)](https://kuber.studio/WRITN/#typefaces)

Start with [a garden](https://kuber.studio/WRITN/?face=Laurel&text=GARDEN), [a masthead](https://kuber.studio/WRITN/?face=Edition&text=Edition) or [a theatre sign](https://kuber.studio/WRITN/?face=Marquee&text=OPEN). Each pen has its own way of moving through a bend, crossing a stroke and lifting off the page.

- Start typing to replace the opening word. Use **Esc** to leave the editor, then **←** and **→** to change pens.
- Choose **Adjust → Pull anchors** to bend the whole composition. Drag the handles or use arrow keys on a focused handle. Double-click a handle to release it.
- **Export** saves a 3,200-pixel PNG with an optional transparent background. An editable link carries the public pen, text, seed, controls and anchor positions. Anyone with the link can read that text.

## Give it your hand

1. In [Teach](https://kuber.studio/WRITN/teach/), draw on the guidelines, photograph lettering and transcribe it, or load a local font you can use. For a first try, the built-in cursive sample needs no file.
2. Check the cuts before training. Exclude anything it has read incorrectly. Include different letters to teach the shape and repeated letters to teach how it varies.
3. Inspect the generated alphabet. Name the typeface and save it to **My typefaces**. Open it in the playground to use your own strokes with any of the twenty pens.
4. Export a **.writn** file for backup. The library lives in this browser’s IndexedDB. Clearing site data removes it. Your learned model can reproduce personal handwriting, so treat that file with care.

## What makes the letters

**The playground** starts with 94 original centreline drawings or paths extracted from your learned typeface. It uses a seeded process to vary each occurrence, checks how far previous strokes reach into the line and fits the next stroke against them. A moving field and six optional anchors bend the passage. Canvas draws each pen along these paths without consulting installed fonts for the specimen. The interface uses ordinary browser text.

**The neural writer** learns from examples. The base network was trained on [openly licensed type families](https://kuber.studio/WRITN/credits.html). A decoder generates a 64 × 64 signed distance field for a character at a given style. In the lab, WebGL2 combines the fields before drawing. Pulling a point changes the common style and rewrites the other letters too.

**The browser trainer** adapts four style vectors and decoder weights, then solves for a shared detail layer in place of the former 260-step second training pass. Repeated examples teach it which dimensions tend to vary together. The base checkpoint is unchanged.

| Three-face Chrome benchmark | Previous | Current |
| --- | ---: | ---: |
| Total fitting time | 36.01 s | 6.17 s |
| Mean ink overlap on supplied letters | 87.43% | 92.71% |
| Mean ink overlap on withheld letters | 59.65% | 59.65% |
| Typical saved file | 1.39 MB | 2.09 MB |

This small comparison uses 22 supplied and 40 withheld characters per face. Connected scripts remain difficult. See the [measurement method, limitations and file format](docs/neural.md). The playground supports printable ASCII, space and line breaks. The neural writer has an 80-character Latin repertoire. Fine details may disappear during tracing.

## Further experiments

The [style map](https://kuber.studio/WRITN/lab.html#map), [poster](https://kuber.studio/WRITN/lab.html#poster) and [numbered styles](https://kuber.studio/WRITN/#2026) live in the neural lab. Matter explores five other materials.

[Melt](https://kuber.studio/WRITN/matter/melt/) · [Heap](https://kuber.studio/WRITN/matter/heap/) · [Ductus](https://kuber.studio/WRITN/matter/ductus/) · [Mycel](https://kuber.studio/WRITN/matter/mycel/) · [Murmur](https://kuber.studio/WRITN/matter/murmur/)

## Run locally

The site is static. Serve the site directory over HTTP and open [localhost:8000](http://localhost:8000). No build step or API key is required. Teach and Neural lab use TensorFlow.js and WebGL2. The standard pens use Canvas 2D.

~~~sh
python -m http.server -d site 8000
~~~

For Chrome tests, set CHROME to the browser executable if it is outside the paths in tools/browser.js.

~~~sh
cd tools
npm ci
npm test
node neural-bench.js           # additional Windows typeface benchmark
node specimens.js              # regenerate README and link previews with ffmpeg
~~~

## Change the system

| File | Role |
| --- | --- |
| [spines.js](site/js/spines.js) | Original paths, with 100 units per capital height |
| [loom.js](site/js/loom.js) and [atelier.js](site/js/atelier.js) | Layout, deformation and pens |
| [press.js](site/js/press.js) | Input, motion, sharing and export |
| [model.js](site/js/model.js) and [page.js](site/js/page.js) | Neural model, local adaptation and field rendering |
| [read.js](site/js/read.js) and [teach.js](site/js/teach.js) | Drawings, segmentation and teaching workflow |
| [hand.js](site/js/hand.js) and [library.js](site/js/library.js) | Portable files and browser library |
| [learned-spines.js](site/js/learned-spines.js) | Distance fields to sampled pen movements |

To contribute a pen, add a drawing function and an entry to WritnAtelier in atelier.js. Give it a unique name, ink and paper colours, pressure, width and flow. Draw only from the provided path, time and seeded randomness. Check mixed case, digits, punctuation, touch layout and transparency. The [specification](https://kuber.studio/WRITN/spec.html) includes a minimal rendering example.

## Rebuild the base model

The Python scripts under train/ use PyTorch. Replacing the checkpoint can invalidate saved styles and reshuffle numbered specimens. Keep the weights, metadata and style map together.

~~~sh
git clone --depth 1 https://github.com/google/fonts
cd train
python build_dataset.py --fonts ../fonts --out DATA
python train.py --data DATA --hours 3
python peek.py --data DATA
python adapt.py --data DATA
python export.py --data DATA --out ../site/model
python credits.py --data DATA
~~~

[![Mango season, After the tide, A river score and Eyes of stone](site/og.png)](https://kuber.studio/WRITN/)

# WRITN

What if you could type with a shop sign, a handwritten note, or the current of a waterfall?

**[Open the studio](https://kuber.studio/WRITN/)** · [Writer](https://kuber.studio/WRITN/writer.html) · [Teach](https://kuber.studio/WRITN/teach/) · [Neural lab](https://kuber.studio/WRITN/lab.html) · [Materials](https://kuber.studio/WRITN/materials.html) · [About](https://kuber.studio/WRITN/about.html)

## [Axon](https://kuber.studio/WRITN/?piece=axon)

Kuber’s notebook alphabet follows the edges of a cube. The front and back corners line up in the reading view. Drag to see where the strokes go in depth. Try **WRITN**, adjust the weight and save the projection as SVG or PNG. Lowercase shares the 26 capital forms. All ten digits have their own routes.

[Alphabet sheet](docs/axon.png) · [Thin graphite](https://kuber.studio/WRITN/?piece=axon&weight=5&finish=graphite&text=WRITN) · [Axon with other pens](https://kuber.studio/WRITN/materials.html?face=Carbon&strokes=axon&text=AXON)

## Four pairs of found objects

Type over the artwork, move across it or drop a picture on the canvas. Change the second image under **Behind the marks**. A personal typeface saved in this browser can supply the strokes.

| Study | What the images do |
| --- | --- |
| [Mango season](https://kuber.studio/WRITN/?piece=market) | An original AI-generated fruit sign supplies weathered paint and pigment. Agate gives the word mineral bands. |
| [After the tide](https://kuber.studio/WRITN/?piece=garden) | An Anna Atkins cyanotype and a leaf photograph turn pen movements into branches. |
| [A river score](https://kuber.studio/WRITN/?piece=river) | Hokusai’s waterfall crosses a medieval musical manuscript. The text writes a score above the current. |
| [Eyes of stone](https://kuber.studio/WRITN/?piece=iris) | Peacock colours run through plumes whose eyes follow the profile of blue lace agate. |

These are authored drawing systems. Changing the second image changes a material property specific to that study. See the [source photographs and rights](site/sources/README.md).

## A word the sample never contained

[Writer](https://kuber.studio/WRITN/writer.html) opens with **mango → letters**. The words share zero characters. Ten starter studies fit one word each. Ballpoint begins with Kuber’s traced handwriting. The others are controlled synthetic examples made from designs represented in the structural library. They demonstrate the mechanism, not performance on unknown designs.

- **Teach** from a drawing, a transcribed photo or a local font. Check the cuts, inspect predictions, then save the identity in your browser. Training runs locally. Use **Write with it** to try a passage.
- **Context** feeds the gaps between neighbours, word position, punctuation and pace back into the decoder. The same-seed comparison lets you inspect the middle letter of two words.
- **Shape** controls spacing, arch, pace and a freehand baseline. Try making “ocean” ripple and “rise” climb. Save the behaviour with the typeface.
- **Export** saves an SVG of the current paths, a transparent PNG or a portable .writn identity. Editable links expose their text to anyone who has the URL. Local identities and uploads disable link sharing.
- **Embed** a live specimen using the [web component](https://kuber.studio/WRITN/embed.html). It redraws when the text or attributes change.

~~~html
<script defer src="https://kuber.studio/WRITN/writn.js"></script>
<writn-text study="Broadside" context="1.2">A moving line</writn-text>
~~~

**Privacy.** Browser storage is local to this device and origin. Export a backup before clearing site data. A .writn style can reproduce handwriting and by default may contain vector traces of the supplied characters. Disable traces in Teach to omit them. Anyone with a public style file can download it.

## How much does it learn?

The base network learned from openly licensed designs. It represents an occurrence with four style vectors and predicts a 64 × 64 signed field. A gradient through the decoder changes the style in response to adjacent ink. A regularised detail layer fits observed errors. Samples of up to eight distinct characters use a smaller update to avoid distorting the rest of the alphabet.

The hybrid renderer fits a geometric guide from 26 openly licensed designs. Optional traces preserve the contours you supplied. Predicted changes in stroke mass, width, angle and position deform control points. This constrains topology. A few letters can still lead to the wrong structure, especially in connected scripts. More examples help. The underlying checkpoint remains at 7,000 training steps.

The [technical specification](https://kuber.studio/WRITN/spec.html) separates the field model from the vector renderer. See [field training benchmarks](docs/neural.md), [small samples](docs/oneshot.md), [neighbour conditioning](docs/coarticulation.md), [structural fitting](docs/structure-fit.md) and [source licences](site/model/structures/credits.txt).

Writer supports 80 Latin letters, digits and punctuation marks plus spaces and line breaks, up to 160 characters. Studio and Materials support printable ASCII with 64 and 180 character limits respectively. The software produces lettering for a browser or artwork. It does not install a system keyboard.

## Extend WRITN

| Task | Where to start |
| --- | --- |
| Add a drawing system | [studio.js](site/js/studio.js) defines the pair of sources and a paint function. See [market.js](site/js/market.js) for the scene contract. Credit new sources. |
| Add a material | [atelier.js](site/js/atelier.js) consumes a sampled path, pressure, phase, time and seeded random generator. |
| Teach a behaviour | [flow.js](site/js/flow.js) handles word rules, optical layout and baseline interpolation. [writer.js](site/js/writer.js) handles editing and export. |
| Work with model features | [model.js](site/js/model.js), [coarticulation.js](site/js/coarticulation.js), [structure-fit.js](site/js/structure-fit.js) and [structure.js](site/js/structure.js) |
| Save a hand or use one in a page | [hand.js](site/js/hand.js), [library.js](site/js/library.js), [traces.js](site/js/traces.js) and [writn.js](site/writn.js) |

## Run locally

Serve the static directory over HTTP. No build or API key is needed.

~~~sh
python -m http.server -d site 8000
~~~

Open [localhost:8000](http://localhost:8000). For Chrome tests set CHROME if the executable is outside the paths in tools/browser.js.

~~~sh
cd tools
npm ci
npm test
node neural-bench.js        # optional Windows font benchmark
node structure-fit.js       # separate synthetic retrieval check
node studio.js --build      # regenerate the four image studies
node axon.js --build        # render the Axon plate and alphabet specimen
node cover.js               # generate the social preview
node studies.js             # refit the ten one-word references
~~~

To rebuild the structural bank with fonttools, Pillow and numpy, run `python train/structures.py path/to/cache`. The script pins a revision of google/fonts and emits the licence ledger with the bank.

## Rebuild the base model

The scripts under train/ use PyTorch. Replacing the checkpoint can invalidate saved styles and numbered specimens. Keep the weights, metadata and style map together.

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

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.png"><img src="docs/hero-light.png" alt="The word writn as one body of ink, with the points that carry its shape and contour lines running round the whole word"></picture></p>

# WRITN

Every font you've ever used is a box. In the 1450s a letter became a block of metal so it was convenient to reuse, and almost six centuries later every digital font still fakes that block and stamps it out the same way.

WRITN learns what makes a piece of lettering itself, then makes new letters in it as you type. Show it a shop sign, a poster, a tag, a blackletter masthead or your own handwriting. A small model trains on it in your browser, and then you write with it.

**Site:** https://kuber.studio/WRITN/

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/wild-dark.png"><img src="docs/wild-light.png" alt="Six letterings nobody drew: crossed, sliced, ribbed and blocked, each with its number"></picture>

## What is different from a font

| A font | WRITN |
|---|---|
| One drawing per character, repeated | A new letter for every keypress. No two e's match |
| A box per letter, with a fixed advance width | Each letter is fitted against the shape beside it |
| Outlines, drawn one after another | The whole passage is one field of ink, so letters lean, touch and fuse |
| Weight and width axes its designer chose | 64 numbers you can move anywhere, including between two letterings |
| Pull a point and one corner of one letter moves | Pull a point and the model finds the style that would put it there. Every letter follows |
| Effects are applied letter by letter | A slice, a wave or a hollow runs through the whole passage, because it is one shape |
| Doesn't know what it says | `LOUD`, `quiet...` and what words mean change how they are written |
| A file of letters | A file of style. `.writn` holds no letters at all |

## How it works

1. **Read.** An encoder looks at each letter it is shown and votes for a style, 64 numbers. The votes are pooled. The same network recognises characters, which is how a page of joined writing is taken apart when you say what it says (`site/js/read.js`).
2. **Learn.** Starting from that reading, the model trains on those letters in the browser with TensorFlow.js (`Model.learn` in `site/js/model.js`). It keeps two results: a short, gentle one for the letters it was never shown, and a longer close study for the ones it was. `train/adapt.py` is the experiment behind that.
3. **Write.** A decoder takes a style and a character and makes a 64×64 signed distance field. Each keypress gets a slightly different style, by as much as the letters you showed it differ from each other.
4. **Fuse.** All the fields are summed into one before anything is drawn (`site/js/page.js`).

Nothing you type, draw or upload leaves the page.

## Wilder than its sources

A font library is mostly well-behaved, so half of what the model studies is bent first (`train/wild.py`): stretched, leaned, waved, tapered, reversed in contrast, one recipe per design so that it stays a style. When you press **Go wild**, two letterings are crossed and pushed, and the half of the model that reads decides whether the half that writes is still legible. Every result has a number, and the number is a link: `https://kuber.studio/WRITN/#2026`. Numbers belong to a version of the model, so retraining reshuffles them.

## Layout

```
site/            the website, static, no build step
  js/model.js      the model: read, write, learn
  js/read.js       lettering out of photos, pages and fonts
  js/page.js       the field renderer and the passage
  js/points.js     points that pull the whole style
  js/knobs.js      bending the finished ink
  js/hand.js       the .writn file
  model/           trained weights (9 MB) and the map of letterings
  matter/          Melt, Heap, Ductus, Mycel, Murmur: five answers to "what is a letter made of?"
train/           how the model was made (PyTorch, runs on a laptop CPU)
tools/           browser tests, and pictures.js for the images here
```

## Run it

```sh
python -m http.server -d site 8000         # then open http://localhost:8000
cd tools && npm install && npm test        # needs Chrome
```

## Train it

```sh
git clone --depth 1 https://github.com/google/fonts
cd train
python build_dataset.py --fonts ../fonts --out DATA    # fonts to distance fields
python train.py --data DATA --hours 3                  # resumes if stopped
python peek.py --data DATA                             # unseen families, true and written
python adapt.py --data DATA                            # which fine-tuning helps letters it wasn't shown
python export.py --data DATA --out ../site/model       # weights for the browser
python credits.py --data DATA
```

5% of families are kept out of training, chosen by a hash of their name, and every result quoted here is measured on those.

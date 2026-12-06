# WRITN

Every font you've ever used is a box. In the 1450s a letter became a block of metal so it was convenient to reuse, and almost six centuries later every digital font still fakes that block and stamps it out the same way.

WRITN learns what makes a piece of lettering itself, then makes new letters in it as you type. Show it your handwriting, a shop sign or a poster. A small model trains on it in your browser, and then you write with it.

**Site:** https://kuber.studio/WRITN/

## What is different from a font

| A font | WRITN |
|---|---|
| One drawing per character, repeated | A new letter for every keypress. No two e's match |
| A box per letter, with a fixed advance width | Each letter is fitted against the shape beside it |
| Outlines, drawn one after another | The whole passage is one field of ink, so letters lean, touch and fuse |
| Weight and width axes its designer chose | 64 numbers you can move anywhere, including between two letterings |
| Doesn't know what it says | `LOUD`, `quiet...` and what words mean change how they are written |
| A file of letters | A file of style. `.writn` holds no letters at all |

## How it works

1. **Read.** An encoder looks at each letter it is shown and votes for a style, 64 numbers. The votes are pooled. The same network recognises characters, which is how a page of joined writing is taken apart when you say what it says (`site/js/read.js`).
2. **Learn.** Starting from that reading, the model trains on your letters in the browser with TensorFlow.js (`Model.learn` in `site/js/model.js`). It keeps two results: a short, gentle one for the letters you never showed it, and a longer close study for the ones you did. `train/adapt.py` is the experiment behind that.
3. **Write.** A decoder takes a style and a character and makes a 64×64 signed distance field. Each keypress gets a slightly different style, by as much as your own letters differ from each other.
4. **Fuse.** All the fields are summed into one before anything is drawn (`site/js/page.js`).

Nothing you type, draw or upload leaves the page.

## Layout

```
site/            the website, static, no build step
  js/model.js      the model: read, write, learn
  js/read.js       lettering out of photos, pages and fonts
  js/page.js       the field renderer and the passage
  js/hand.js       the .writn file
  model/           trained weights (6 MB) and the map of letterings
  matter/          Melt, Heap, Ductus, Mycel, Murmur: five answers to "what is a letter made of?"
train/           how the model was made (PyTorch, runs on a laptop CPU)
tools/           browser tests and screenshots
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

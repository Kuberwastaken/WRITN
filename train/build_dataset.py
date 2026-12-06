"""Render openly licensed fonts (a google/fonts checkout) into distance fields.

    python build_dataset.py --fonts ../fonts --out DATA

Writes fields.npy (uint8, fonts x chars x 64 x 64; 0 = CLIP em outside, 255 = CLIP em inside),
meta.npz (advance widths, which characters exist) and fonts.json (file, family, category, licence)."""
import argparse, json, re, hashlib
from multiprocessing import Pool
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import distance_transform_edt as edt
from common import CHARS, N, SPAN, X0, Y0, CAP, CLIP

UP = 4
R = N * UP                       # raster size
PX = R / SPAN                    # raster pixels per em


def field(font, ch):
    im = Image.new("L", (R, R), 0)
    ImageDraw.Draw(im).text((-X0 * PX, -Y0 * PX), ch, font=font, fill=255, anchor="ls")
    ink = np.asarray(im) > 127
    if ink.sum() < 12 or ink[0].any() or ink[-1].any() or ink[:, 0].any() or ink[:, -1].any():
        return None
    d = (edt(~ink) - edt(ink)) / PX
    d = d.reshape(N, UP, N, UP).mean((1, 3))
    return np.clip(np.round(127.5 - 127.5 * d / CLIP), 0, 255).astype(np.uint8)


def one(job):
    path, axes, info = job
    try:
        def load(size):
            f = ImageFont.truetype(str(path), size)
            if axes is not None:
                f.set_variation_by_axes(axes)
            return f
        f = load(1000)
        top = f.getbbox("H", anchor="ls")[1]
        if top > -250 or top < -1400:
            return None
        size = CAP * PX * 1000 / -top
        f = load(int(round(size)))
        from fontTools.ttLib import TTFont
        cmap = TTFont(str(path), lazy=True).getBestCmap()
        out = np.zeros((len(CHARS), N, N), np.uint8); ok = np.zeros(len(CHARS), bool); adv = np.zeros(len(CHARS), np.float32)
        for i, ch in enumerate(CHARS):
            if ord(ch) not in cmap:
                continue
            g = field(f, ch)
            if g is not None:
                out[i], ok[i], adv[i] = g, True, f.getlength(ch) / PX
        if ok[:26].sum() < 24 or ok[:62].sum() < 52:
            return None
        a, b = out[0].astype(int), out[26].astype(int)
        return out, ok, adv, dict(info, caps_only=bool(np.abs(a - b).mean() < 3))
    except Exception:
        return None


def jobs(root):
    for meta in sorted(root.glob("*/*/METADATA.pb")):
        text = meta.read_text("utf8", "ignore")
        cat = (re.findall(r'category: "(\w+)"', text) or ["?"])[0]
        lic = (re.findall(r'license: "(\w+)"', text) or ["?"])[0]
        if 'subsets: "latin"' not in text:
            continue
        fam = (re.findall(r'^name: "(.+)"', text, re.M) or [meta.parent.name])[0]
        for p in sorted(meta.parent.glob("*.ttf")):
            info = dict(file=p.relative_to(root).as_posix(), family=fam, category=cat, license=lic)
            if "[" not in p.name:
                yield p, None, info
                continue
            try:
                ax = ImageFont.truetype(str(p), 20).get_variation_axes()
            except Exception:
                continue
            rnd = np.random.default_rng(int(hashlib.md5(p.name.encode()).hexdigest()[:8], 16))
            yield p, [a["default"] for a in ax], info
            for _ in range(2):           # two random points in the design space of a variable font
                yield p, [float(rnd.uniform(a["minimum"], a["maximum"])) for a in ax], info


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--fonts", type=Path, required=True); ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args(); todo = list(jobs(a.fonts)); print(len(todo), "designs to try", flush=True)
    raw = open(a.out / "fields.raw", "wb"); oks, advs, infos = [], [], []
    with Pool(8) as pool:
        for k, r in enumerate(pool.imap(one, todo, chunksize=4)):
            if r:
                raw.write(r[0].tobytes()); oks.append(r[1]); advs.append(r[2]); infos.append(r[3])
            if k % 400 == 0:
                print(k, len(infos), flush=True)
    raw.close()
    n = len(infos); np.savez(a.out / "meta.npz", ok=np.array(oks), adv=np.array(advs))
    (a.out / "fonts.json").write_text(json.dumps(infos))
    cats = {}
    for i in infos: cats[i["category"]] = cats.get(i["category"], 0) + 1
    print(n, "designs", len({i["family"] for i in infos}), "families", cats)

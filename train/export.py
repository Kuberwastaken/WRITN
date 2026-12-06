"""Pack a checkpoint for the browser: python export.py --data DATA --out ../site/model

writn.bin   weights as 8-bit integers, in TensorFlow's layout
writn.json  tensor table, character set, style axes, the map of letterings, and a reference output
            that tools/parity.js checks the browser against"""
import argparse, json
from pathlib import Path
import numpy as np, torch
from common import CHARS, ZDIM
from data import Letters, held_out
from model import Encoder, Decoder, pool

ap = argparse.ArgumentParser(); ap.add_argument("--data", required=True); ap.add_argument("--out", type=Path, required=True); ap.add_argument("--recipe", default="recipe.json"); a = ap.parse_args()
ck = torch.load(Path(a.data) / "writn.pt", map_location="cpu"); E, D = Encoder(), Decoder(); E.load_state_dict(ck["Ea"]); D.load_state_dict(ck["Da"])
table, blob, scales, at = [], [], [], 0
for pre, net in (("E.", E), ("D.", D)):
    for name, t in net.state_dict().items():
        t = t.detach().numpy(); base, kind = name.rsplit(".", 1)
        out = pre + "emb" if base == "emb" else pre + base + (".w" if kind == "weight" else ".b")
        if t.ndim == 4: t = t.transpose(2, 3, 1, 0)
        elif t.ndim == 2 and base != "emb": t = t.T
        k = np.abs(t).reshape(-1, t.shape[-1]).max(0) / 127 + 1e-12           # one scale per output; a bias gets its own
        table.append(dict(name=out, shape=list(t.shape), at=at, scale=len(scales))); scales += [float(f"{x:.6g}") for x in k]; blob.append(np.round(t / k).astype(np.int8).ravel()); at += t.size

# ---- every lettering's style
L = Letters(a.data, "train"); n = len(L.info); Zs = np.zeros((n, ZDIM), np.float32); reads = "aegnorstdhybkSRHEAGM25"
with torch.no_grad():
    for i in range(n):
        c = np.array([CHARS.index(k) for k in reads if L.ok[i, CHARS.index(k)]]); v, w, _ = E(L.fields(np.repeat(i, len(c)), c)[:, None], torch.from_numpy(c)); Zs[i] = pool(v, w, 1)[0].numpy()

# ---- axes: directions in style space that move one measured property and leave the others where they are
def measure(i):
    f = {k: L.x[i, CHARS.index(k)].astype(np.float32) / 127.5 - 1 for k in "noexlHdhaESO"}; ink = {k: v > 0 for k, v in f.items()}
    def edge(m): return (m[:, 1:] ^ m[:, :-1]).sum() + (m[1:] ^ m[:-1]).sum()
    weight = np.mean([2 * ink[k].sum() / max(1, edge(ink[k])) for k in "noelHdh"])
    width = np.mean([np.ptp(np.flatnonzero(ink[k].any(0))) if ink[k].any() else 10 for k in "noeHO"])
    xh = np.mean([42.7 - np.flatnonzero(ink[k].any(1))[0] if ink[k].any() else 20 for k in "xn"])
    def slant(m):
        y, x = np.nonzero(m); 
        return -np.cov(x, y)[0, 1] / (np.var(y) + 1e-6) if len(x) > 9 else 0
    sl = np.mean([slant(ink[k]) for k in "lHhd"])
    o = f["o"]; m = ink["o"]; contrast = 0.0
    if m.any():
        r, c = int(np.nonzero(m)[0].mean()), int(np.nonzero(m)[1].mean()); contrast = np.log((m[r].sum() + 1) / (m[:, c].sum() + 1))
    edge_rough = np.mean([edge(ink[k]) / (np.ptp(np.flatnonzero(ink[k].any(0))) + np.ptp(np.flatnonzero(ink[k].any(1))) + 1) for k in "lHEno" if ink[k].any()])
    adv = L.adv[i]; gap = np.mean([adv[CHARS.index(k)] - (np.ptp(np.flatnonzero(ink[k].any(0))) + 1) * 1.5 / 64 for k in "noeaud"if k in ink and ink[k].any()])
    return [weight, width, xh, sl, contrast, edge_rough, -gap, L.info[i]["category"] == "HANDWRITING"]
names = ["weight", "width", "xheight", "slant", "contrast", "ornament", "joined", "hand"]
P = np.array([measure(i) for i in range(n)], np.float64); P = np.where(np.isfinite(P), P, np.nanmedian(np.where(np.isfinite(P), P, np.nan), 0)); lo, hi = np.percentile(P, [1, 99], 0); P = np.clip(P, lo, np.maximum(hi, lo + 1e-6)); P[:, 7] = [L.info[i]["category"] == "HANDWRITING" for i in range(n)]
Q = (P - P.mean(0)) / P.std(0); X = np.c_[Q, np.ones(n)]; B = np.linalg.lstsq(X, Zs, rcond=None)[0]
axes = {k: dict(v=[round(float(x), 5) for x in B[j]]) for j, k in enumerate(names)}

# ---- the map: one regular design per family, two dimensions, neighbours alike
first = {}
for i, f in enumerate(L.info):
    if f["family"] not in first: first[f["family"]] = i
ids = np.array(sorted(first.values()))
from sklearn.manifold import TSNE
xy = TSNE(2, perplexity=25, init="pca", random_state=4).fit_transform(Zs[ids] / Zs.std(0)); xy = (xy - xy.min(0)) / np.ptp(xy, 0)
q = np.abs(Zs[ids]).max() / 127
places = [dict(n=L.info[i]["family"], c=L.info[i]["category"][0], x=round(float(x), 4), y=round(float(y), 4), u=int(held_out(L.info[i]["family"]))) for i, (x, y) in zip(ids, xy)]
zq = np.round(Zs[ids] / q).astype(np.int8)

# ---- what each character usually measures, for reading pages (em)
w_, l_ = np.zeros((n, len(CHARS))) * np.nan, np.zeros((n, len(CHARS))) * np.nan
for i in ids:
    cols = (np.asarray(L.x[i]) > 127).any(1)
    for k in range(len(CHARS)):
        c = np.flatnonzero(cols[k])
        if L.ok[i, k] and len(c): l_[i, k] = c[0] * 1.5 / 64 - 0.3; w_[i, k] = (np.ptp(c) + 1) * 1.5 / 64
shape = dict(w=np.nanmedian(w_, 0).round(3).tolist(), l=np.nanmedian(l_, 0).round(3).tolist(), xh=round(float(np.median(P[ids, 2])) * 1.5 / 64, 3))

# ---- reference output for the parity check
with torch.no_grad():
    i = int(ids[3]); c = np.array([CHARS.index(k) for k in "aR5"]); x = L.fields(np.repeat(i, 3), c); v, w, r = E(x[:, None], torch.from_numpy(c)); z = pool(v, w, 1); f, adv = D(z.repeat(3, 1), torch.from_numpy(c))
a.out.mkdir(parents=True, exist_ok=True); np.concatenate(blob).tofile(a.out / "writn.bin"); zq.tofile(a.out / "places.bin")
(a.out / "parity.json").write_text(json.dumps(dict(chars="aR5", x=[round(float(t), 4) for t in x.ravel()], z=z[0].tolist(), field=[round(float(t), 4) for t in f.ravel()], adv=adv.tolist())))
(a.out / "writn.json").write_text(json.dumps(dict(chars=CHARS, tensors=table, scales=scales, steps=ck["step"], designs=len(L.ids), families=len({L.info[i]["family"] for i in L.ids}), params=int(at),
    recipe=json.loads(Path(a.recipe).read_text()), sd=[round(float(t), 4) for t in Zs.std(0)], mean=[round(float(t), 4) for t in Zs.mean(0)], axes=axes, shape=shape, places=places, placeScale=float(q)), separators=(",", ":")))
print("exported step", ck["step"], at, "weights", len(places), "places")

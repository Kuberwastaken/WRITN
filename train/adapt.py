"""Which way of learning a new hand helps the letters it was NOT shown?

Takes families the model never trained on, shows it some letters of each, fine-tunes the way the browser does,
and scores the rest of the alphabet before and after. The winner goes in recipe.json.
    python adapt.py --data DATA [--fonts 10]"""
import argparse, copy, json
from pathlib import Path
import numpy as np, torch
from common import CHARS
from data import Letters
from model import Encoder, Decoder, pool
from train import field_loss, iou

ap = argparse.ArgumentParser(); ap.add_argument("--data", required=True); ap.add_argument("--fonts", type=int, default=10); ap.add_argument("--shown", type=int, default=26); ap.add_argument("--only"); a = ap.parse_args()
torch.manual_seed(0); ck = torch.load(Path(a.data) / "writn.pt", map_location="cpu"); E, D0 = Encoder(), Decoder(); E.load_state_dict(ck["Ea"]); D0.load_state_dict(ck["Da"]); L = Letters(a.data, "test"); rng = np.random.default_rng(3)
fams, pick = set(), []
for cat in ("HANDWRITING", "DISPLAY", "HANDWRITING", "SERIF") * a.fonts:
    for i in L.ids:
        if L.info[i]["category"] == cat and L.info[i]["family"] not in fams and L.ok[i, :62].all(): fams.add(L.info[i]["family"]); pick.append(i); break
pick = pick[:a.fonts]
Z = dict(steps=120, lrZ=0.02, stay=0.005, noise=0.03)
RECIPES = {
    "style only": dict(Z, lrW=0.0, layers=[]),
    "style, gently": dict(Z, lrZ=0.007, stay=0.02, lrW=0.0, layers=[]),
    "style + film 3e-4": dict(Z, lrW=3e-4, layers=["D.film"]),
    "style + film 1e-3": dict(Z, lrW=1e-3, layers=["D.film"]),
    "style + mix 1e-4": dict(Z, lrW=1e-4, layers=["D.film", "D.mix"]),
    "style + mix 3e-4": dict(Z, lrW=3e-4, layers=["D.film", "D.mix"]),
}


def run(i, r, marks):
    g = np.random.default_rng(i); have = np.flatnonzero(L.ok[i, :62]); p = g.permutation(have); s, u = p[:a.shown], p[a.shown:]
    X, C = L.fields(np.repeat(i, len(s)), s), torch.from_numpy(s); Y, U = L.fields(np.repeat(i, len(u)), u), torch.from_numpy(u)
    with torch.no_grad(): v, w, _ = E(X[:, None], C); z0 = pool(v, w, 1)
    D = copy.deepcopy(D0); zs = [z0.clone().requires_grad_() for _ in range(4)]; ps = [q for n, q in D.named_parameters() if any(("D." + n).startswith(l) for l in r["layers"])]
    for q in D.parameters(): q.requires_grad_(False)
    for q in ps: q.requires_grad_(True)
    oz = torch.optim.Adam(zs, r["lrZ"], (0.9, 0.99)); ow = torch.optim.Adam(ps, r["lrW"], (0.9, 0.99)) if ps else None; out = []

    def score():
        with torch.no_grad(): q, _ = D([z.repeat(len(u), 1) for z in zs], U); k, _ = D([z.repeat(len(s), 1) for z in zs], C); return field_loss(q, Y).item(), iou(q, Y), iou(k, X)
    for t in range(r["steps"] + 1):
        if t in marks: out.append(score())
        if t == r["steps"]: break
        b = torch.from_numpy(g.choice(len(s), min(24, len(s)), replace=False)); q, _ = D([z.repeat(len(b), 1) + r["noise"] * torch.randn(len(b), 64) for z in zs], C[b])
        loss = field_loss(q, X[b]) + r["stay"] * sum(((z - z0) ** 2).mean() for z in zs); oz.zero_grad(); ow and ow.zero_grad(); loss.backward(); oz.step(); ow and ow.step()
    return out


if __name__ == "__main__":
    marks = (0, 30, 60, 120); print("families:", [L.info[i]["family"] for i in pick]); best = None
    for name, r in RECIPES.items():
        if a.only and a.only not in name: continue
        S = np.mean([run(i, r, marks) for i in pick], 0); print(f"{name:22s} unseen letters, error: " + "  ".join(f"{m}:{x[0]:.4f}" for m, x in zip(marks, S)) + "   overlap: " + "  ".join(f"{x[1]:.3f}" for x in S) + "   shown: " + "  ".join(f"{x[2]:.3f}" for x in S), flush=True)
        k = int(np.argmin(S[:, 0])); 
        if best is None or S[k, 0] < best[0]: best = (S[k, 0], name, marks[k], S[0], S[k])
    print("best:", best[1], "at step", best[2]); print(json.dumps(dict(RECIPES[best[1]], steps=best[2], batch=24)))

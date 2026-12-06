"""A sheet of held-out families: for each, the true letters, then the model's version from 8 other letters.
    python peek.py --data DATA --out peek.png"""
import argparse, numpy as np, torch
from pathlib import Path
from PIL import Image
from common import CHARS
from data import Letters
from model import Encoder, Decoder, pool
ap = argparse.ArgumentParser(); ap.add_argument("--data", required=True); ap.add_argument("--out", default="peek.png"); ap.add_argument("--rows", type=int, default=9); a = ap.parse_args()
ck = torch.load(Path(a.data) / "writn.pt", map_location="cpu"); E, D = Encoder(), Decoder(); E.load_state_dict(ck["Ea"]); D.load_state_dict(ck["Da"]); L = Letters(a.data, "test")
show = [CHARS.index(c) for c in "aegnkwyRSQBW&358"]; refs = [CHARS.index(c) for c in "ohtdHEm2"]; fam, pick = set(), []
for cat in ("HANDWRITING", "DISPLAY", "HANDWRITING", "SERIF", "HANDWRITING", "DISPLAY", "SANS_SERIF", "HANDWRITING", "DISPLAY") * 4:
    for i in L.ids:
        if L.info[i]["category"] == cat and L.info[i]["family"] not in fam and L.ok[i, show + refs].all(): fam.add(L.info[i]["family"]); pick.append(i); break
g = lambda f: np.clip(255 - (f * 6 + 0.5).clip(0, 1) * 255, 0, 255).astype(np.uint8); out = []
for i in pick[:a.rows]:
    with torch.no_grad():
        c = torch.tensor(refs); v, w, _ = E(L.fields(np.repeat(i, len(refs)), np.array(refs))[:, None], c); p, _ = D(pool(v, w, 1).repeat(len(show), 1), torch.tensor(show))
    out += [np.concatenate([g(L.fields(np.array([i]), np.array([k]))[0].numpy()) for k in show], 1), np.concatenate([g(x) for x in p.numpy()], 1), np.full((4, 64 * len(show)), 120, np.uint8)]
im = Image.fromarray(np.concatenate(out)); im.save(a.out); print("step", ck["step"], [L.info[i]["family"] for i in pick[:a.rows]])

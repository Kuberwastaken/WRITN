"""Batches: a handful of reference letters from one lettering, and other letters to write in it."""
import json, hashlib
from pathlib import Path
import numpy as np, torch, torch.nn.functional as F
from common import CHARS, N

EDGE_HELD = 0.05      # share of families never trained on


def held_out(family):
    return int(hashlib.md5(("writn:" + family).encode()).hexdigest()[:6], 16) / 0xFFFFFF < EDGE_HELD


class Letters:
    def __init__(s, root, split, seed=0):
        root = Path(root); s.info = json.loads((root / "fonts.json").read_text()); m = np.load(root / "meta.npz")
        s.ok, s.adv = m["ok"], m["adv"]
        s.x = np.memmap(root / "fields.raw", np.uint8, "r", shape=(len(s.info), len(CHARS), N, N))
        s.ids = np.array([i for i, f in enumerate(s.info) if held_out(f["family"]) == (split == "test")])
        fam = {}
        for i in s.ids: fam.setdefault(s.info[i]["family"], []).append(i)
        boost = {"HANDWRITING": 1.8, "DISPLAY": 3.0}
        w = np.array([boost.get(s.info[i]["category"], 1) / len(fam[s.info[i]["family"]]) for i in s.ids])
        s.w = w / w.sum(); s.rng = np.random.default_rng(seed)

    def fields(s, f, c):
        return torch.from_numpy(s.x[f, c].astype(np.float32) / 127.5 - 1)      # +1 deep inside, -1 far outside

    def batch(s, fonts, refs, targets, apart=True):
        """apart: never ask for a letter that was shown."""
        f = s.rng.choice(s.ids, fonts, p=s.w); rc, tc = [], []
        for i in f:
            have = np.flatnonzero(s.ok[i]); p = s.rng.permutation(have)
            rc.append(np.resize(p, refs)); tc.append(p[refs:][:targets] if apart else s.rng.permutation(have)[:targets])
        rc, tc = np.concatenate(rc), np.concatenate(tc); rf, tf = np.repeat(f, refs), np.repeat(f, targets)
        return (s.fields(rf, rc), torch.from_numpy(rc), s.fields(tf, tc), torch.from_numpy(tc), torch.from_numpy(s.adv[tf, tc]))


def rough(x, gen=None):
    """What a photo does to a letter: shifted, leaning, wobbling, with a piece of its neighbour in frame."""
    b = x.shape[0]; r = lambda *s: torch.rand(*s) * 2 - 1
    sc = 1 + 0.08 * r(b); sh = 0.06 * r(b); dx, dy = 0.09 * r(b), 0.06 * r(b)
    th = torch.stack([torch.stack([sc, sh, dx], 1), torch.stack([0.04 * r(b), sc * (1 + 0.05 * r(b)), dy], 1)], 1)
    g = F.affine_grid(th, (b, 1, N, N), align_corners=False)
    wob = F.interpolate(r(b, 2, 6, 6), size=(N, N), mode="bicubic", align_corners=True).permute(0, 2, 3, 1)
    y = F.grid_sample(x[:, None], g + wob * 0.035 * torch.rand(b, 1, 1, 1), padding_mode="border", align_corners=False)[:, 0]
    nb = torch.rand(b) < 0.3
    if nb.any():
        k = int(nb.sum()); o = x[torch.randperm(b)[:k]]; out = torch.full_like(o, -1.0)
        for j in range(k):
            d = int(torch.randint(24, 36, (1,)))
            if torch.rand(1) < 0.5: out[j, :, d:] = o[j, :, :-d]
            else: out[j, :, :-d] = o[j, :, d:]
        y[nb] = torch.maximum(y[nb], out)
    return (y + 0.03 * torch.randn_like(y)).clamp(-1, 1)

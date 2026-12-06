"""Letterings nobody has drawn. A font library is mostly well-behaved, so half of what the model studies is
bent first: one recipe per design, applied to every letter of it, which is what makes it a style and not noise.
Only structure is bent here. Hollows, slices and spikes are finer than a 64 pixel field can hold, so the page
does those to the finished ink instead (the knobs in site/js/page.js)."""
import math
import torch, torch.nn.functional as F
from common import CLIP, N, SPAN, X0, Y0

OPS = ("stretch", "lean", "wave", "taper", "weight", "reverse", "lumps")


def recipe(fonts, share=0.5):
    """One to three operations for a share of the designs; now and then one of them is pushed hard."""
    r = lambda: torch.rand(fonts); s = lambda: torch.sign(torch.rand(fonts) - 0.5); on = {}
    wild = r() < share; score = torch.rand(fonts, len(OPS)); k = torch.randint(1, 4, (fonts, 1)); rank = score.argsort(1).argsort(1); use = (rank < k) & wild[:, None]
    push = torch.where(r() < 0.2, 1.6, 1.0)
    for i, o in enumerate(OPS): on[o] = use[:, i].float()
    return dict(sx=torch.exp(on["stretch"] * (r() * 1.0 - 0.5) * push).clamp(0.45, 1.75), sy=torch.exp(on["stretch"] * (r() * 0.3 - 0.2)), lean=on["lean"] * s() * (0.15 + 0.35 * r()) * push,
                wave=on["wave"] * (0.015 + 0.04 * r()) * push, wf=4 + 9 * r(), wp=6.28 * r(), side=(r() < 0.5).float(), taper=on["taper"] * s() * (0.25 + 0.45 * r()),
                weight=on["weight"] * (r() * 0.085 - 0.025), reverse=on["reverse"] * s() * (0.015 + 0.03 * r()) * push,
                lumps=on["lumps"] * (0.01 + 0.018 * r()) * push, lf=12 + 14 * r())


def slopes(d):
    gx = F.pad(d[:, :, 2:] - d[:, :, :-2], (1, 1)) / 2; gy = F.pad(d[:, 2:] - d[:, :-2], (0, 0, 1, 1)) / 2
    return gx * N / SPAN, gy * N / SPAN


def bend(x, adv, R, each):
    """x: fields (fonts*each, 64, 64) in CLIP units, positive inside. Returns the bent fields and widths."""
    q = {k: v.repeat_interleave(each)[:, None, None] for k, v in R.items()}; e = (torch.arange(N) + 0.5) * SPAN / N
    X, Y = (e + X0)[None, None, :].expand(len(x), N, N), (e + Y0)[None, :, None].expand(len(x), N, N)
    u = X + Y * q["lean"]; v = Y / q["sy"]; u = u + q["wave"] * q["side"] * torch.sin(Y * q["wf"] + q["wp"]); v = v + q["wave"] * (1 - q["side"]) * torch.sin(X * q["wf"] + q["wp"])
    wide = 0.3; u = wide + (u / q["sx"] - wide) / (1 + q["taper"] * (-Y - 0.35)).clamp(0.4, 2)                      # taper: top-heavy or bottom-heavy
    g = torch.stack([(u - X0) / SPAN * 2 - 1, (v - Y0) / SPAN * 2 - 1], -1); d = F.grid_sample(x[:, None], g, padding_mode="border", align_corners=False)[:, 0] * CLIP
    gx, gy = slopes(d); m = torch.sqrt(gx * gx + gy * gy + 1e-6); near = (d.abs() < CLIP * 0.9) & (m > 0.35); d = torch.where(near, d / m.clamp(0.5, 2), d)      # back to true distance
    up = (gy * gy - gx * gx) / (m * m + 0.05); d = d + q["weight"] + q["reverse"] * up * (d.abs() < CLIP * 0.9) + q["lumps"] * torch.sin(X * q["lf"]) * torch.sin(Y * q["lf"] + 1)
    return (d / CLIP).clamp(-1, 1), adv * R["sx"].repeat_interleave(each) + R["weight"].repeat_interleave(each)

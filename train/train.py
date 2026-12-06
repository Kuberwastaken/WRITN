"""python train.py --data DATA --hours 4      (resumes from <data>/writn.pt if it is there)"""
import argparse, sys, time, copy, math
from pathlib import Path
import torch, torch.nn.functional as F
from common import CLIP, ZDIM
from data import Letters, rough
from model import Encoder, Decoder, pool
from wild import recipe, bend

TARGETS = 12
EDGE = 0.06 / CLIP        # a band this wide around the outline counts most


def field_loss(p, t):
    """Distance error, heavier near the outline, plus disagreement about what is ink."""
    w = 0.25 + torch.exp(-(t / EDGE) ** 2)
    dist = (w * (p.clamp(-1.3, 1.3) - t).abs()).mean()
    ink = F.binary_cross_entropy_with_logits(p * 14, torch.sigmoid(t * 14)) 
    # neighbouring points must differ by as much as they really do: this is what keeps edges crisp
    dx = ((p[:, :, 1:] - p[:, :, :-1]) - (t[:, :, 1:] - t[:, :, :-1])).abs() * w[:, :, 1:]; dy = ((p[:, 1:] - p[:, :-1]) - (t[:, 1:] - t[:, :-1])).abs() * w[:, 1:]
    return dist + 0.35 * ink + 1.5 * (dx.mean() + dy.mean())


def iou(p, t):
    a, b = p > 0, t > 0
    return ((a & b).flatten(1).sum(1) / (a | b).flatten(1).sum(1).clamp(min=1)).mean().item()


def evaluate(E, D, data, refs=8, rounds=6, share=0.0):
    data.rng = __import__("numpy").random.default_rng(1); s = [0, 0, 0]
    with torch.no_grad():
        for _ in range(rounds):
            rx, rc, tx, tc, ta = data.batch(24, refs, 8)
            if share: R = recipe(24, share); (rx, _), (tx, _) = bend(rx, torch.zeros(len(rx)), R, refs), bend(tx, ta, R, 8)
            v, w, logit = E(rough(rx)[:, None], rc)
            z = pool(v, w, 24).repeat_interleave(8, 0); p, _ = D(z, tc)
            s[0] += field_loss(p, tx).item() / rounds; s[1] += iou(p, tx) / rounds; s[2] += (logit.argmax(1) == rc).float().mean().item() / rounds
    return s


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--data", required=True); ap.add_argument("--hours", type=float, default=4)
    ap.add_argument("--again", action="store_true", help="start the clock and the learning rate over from the saved weights"); ap.add_argument("--lr", type=float, default=2e-3); ap.add_argument("--threads", type=int, default=9); a = ap.parse_args()
    torch.set_flush_denormal(True)
    if sys.platform == "win32":                 # keep a laptop awake while this runs
        import ctypes; ctypes.windll.kernel32.SetThreadExecutionState(0x80000001)
    torch.set_num_threads(a.threads); ck = Path(a.data) / "writn.pt"
    tr, te = Letters(a.data, "train", int(time.time())), Letters(a.data, "test")
    print(len(tr.ids), "designs to learn from,", len(te.ids), "held out", flush=True)
    E, D = Encoder(), Decoder(); ps = list(E.parameters()) + list(D.parameters())
    opt = torch.optim.AdamW(ps, lr=a.lr, betas=(0.9, 0.98), weight_decay=0.01); step = 0; spent = 0.0
    avg = copy.deepcopy((E, D))
    if ck.exists():
        c = torch.load(ck); E.load_state_dict(c["E"]); D.load_state_dict(c["D"]); avg[0].load_state_dict(c["Ea"]); avg[1].load_state_dict(c["Da"]); opt.load_state_dict(c["opt"]); step, spent = c["step"], 0.0 if a.again else c["spent"]
    t0 = last = time.time(); run = [0.0] * 3; n = 0

    def save():
        tmp = ck.with_suffix(".tmp"); torch.save(dict(E=E.state_dict(), D=D.state_dict(), Ea=avg[0].state_dict(), Da=avg[1].state_dict(), opt=opt.state_dict(), step=step, spent=spent + time.time() - t0), tmp); tmp.replace(ck)

    while True:
        u = (spent + time.time() - t0) / 3600 / a.hours
        if u >= 1: break
        for g in opt.param_groups: g["lr"] = a.lr * min(1, (step + 1) / 400) * (0.03 + 0.97 * 0.5 * (1 + math.cos(math.pi * u)))
        refs = (2, 4, 6)[step % 3]; fonts = 48
        rx, rc, tx, tc, ta = tr.batch(fonts, refs, TARGETS, apart=step % 2 == 0)
        R = recipe(fonts); (rx, _), (tx, ta) = bend(rx, torch.zeros(len(rx)), R, refs), bend(tx, ta, R, TARGETS)
        v, w, logit = E(rough(rx)[:, None], rc); z = pool(v, w, fonts)
        noisy = z + 0.04 * torch.randn_like(z)                # nearby styles must also be letters
        p, adv = D(noisy.repeat_interleave(TARGETS, 0), tc)
        lf = field_loss(p, tx); la = (adv - ta).abs().mean(); lr_ = F.cross_entropy(logit, rc, label_smoothing=0.05)
        loss = lf + 0.3 * la + 0.05 * lr_ + 1e-2 * F.relu(z.abs() - 2).mean()
        opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(ps, 1.0); opt.step(); step += 1
        with torch.no_grad():
            k = min(0.999, step / (step + 50))
            for q, m in zip(avg, (E, D)):
                for x, y in zip(q.parameters(), m.parameters()): x.lerp_(y, 1 - k)
        for i, x in enumerate((lf, la, lr_)): run[i] += x.item()
        n += 1
        if step % 1000 == 0:
            e = evaluate(*avg, te); b = evaluate(*avg, te, share=1.0)
            print(f"{step} {u*100:.0f}% {(time.time()-last)/n:.2f}s/step  field {run[0]/n:.4f} adv {run[1]/n:.4f} read {run[2]/n:.3f} | unseen families: field {e[0]:.4f} overlap {e[1]:.3f} read {e[2]:.3f} | bent: overlap {b[1]:.3f} read {b[2]:.3f}", flush=True)
            run = [0.0] * 3; n = 0; save(); last = time.time()
    save(); print("done", step)

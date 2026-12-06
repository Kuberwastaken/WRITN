"""WRITN's model: read a few letters, get a style; give it a style and a character, get a field.

Deliberately plain: a few strided convolutions to read, dense layers to write, one normalisation, because the
browser (site/js/model.js) runs and fine-tunes exactly the same graph."""
import torch, torch.nn as nn, torch.nn.functional as F
from common import CHARS, N, ZDIM

NC = len(CHARS); CDIM = 48
ENC = (24, 48, 96, 128)
WIDE = 768; LEVELS = 4
act = lambda x: F.leaky_relu(x, 0.2)
pnorm = lambda x: x / torch.sqrt((x * x).mean(1, keepdim=True) + 1e-6)


class Encoder(nn.Module):
    def __init__(s):
        super().__init__()
        ch = (1,) + ENC
        s.conv = nn.ModuleList(nn.Conv2d(ch[i], ch[i + 1], 3, 2, 1) for i in range(4))
        s.fc = nn.Linear(ENC[-1] * 16, 256)
        s.read = nn.Linear(256, NC)                  # which character is this
        s.emb = nn.Embedding(NC, CDIM)
        s.mix = nn.Linear(256 + CDIM, 256)
        s.out = nn.Linear(256, ZDIM + 1)             # a vote for the style, and how much to trust it

    def trunk(s, x):
        for c in s.conv:
            x = pnorm(act(c(x)))
        return act(s.fc(x.flatten(1)))

    def forward(s, x, c):
        h = s.trunk(x)
        o = s.out(act(s.mix(torch.cat([h, s.emb(c)], 1))))
        return o[:, :ZDIM], o[:, ZDIM], s.read(h)


class Decoder(nn.Module):
    """Letters all stand in the same place, so plain dense layers can draw them, at a tenth of the cost of
    convolutions. Style enters at four depths, so learning a new hand can adjust each separately."""
    def __init__(s):
        super().__init__()
        s.emb = nn.Embedding(NC, CDIM)
        s.start = nn.Linear(ZDIM + CDIM, WIDE)
        s.mix = nn.ModuleList(nn.Linear(WIDE, WIDE) for _ in range(LEVELS - 1))
        s.film = nn.ModuleList(nn.Linear(ZDIM + CDIM, WIDE) for _ in range(LEVELS - 1))
        s.last = nn.Linear(WIDE, N * N)
        s.adv = nn.Linear(WIDE, 1)

    def forward(s, z, c):
        """z: (B, ZDIM) or a list of one style per depth. Returns fields (B, 64, 64) and advance widths."""
        e = s.emb(c); zs = z if isinstance(z, (list, tuple)) else [z] * LEVELS
        h = act(s.start(torch.cat([zs[0], e], 1)))
        for m, f, q in zip(s.mix, s.film, zs[1:]):
            h = h + act(m(pnorm(h)) + f(torch.cat([q, e], 1)))
        h = pnorm(h)
        return s.last(h).view(-1, N, N) , s.adv(h)[:, 0] * 0.1 + 0.55


def pool(votes, trust, fonts):
    """Trust-weighted mean of the votes. votes: (fonts*K, Z)."""
    v = votes.view(fonts, -1, votes.shape[1]); w = torch.softmax(trust.view(fonts, -1), 1)
    return (v * w[..., None]).sum(1)

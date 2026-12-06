"""Geometry shared by the dataset, the model and the browser (site/js/model.js holds the same numbers).

A letter is a signed distance field on a 64x64 grid. Coordinates are em, y down, origin on the
baseline at the pen's start. Every lettering is scaled so its capital H is CAP em tall."""
CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,!?'\"-:;()&/@#+=*"
N = 64            # grid
SPAN = 1.5        # em covered by the grid
X0, Y0 = -0.3, -1.0   # em at the grid's left and top edge
CAP = 0.7
CLIP = 0.2        # distances are clipped to +-CLIP em, then divided by it
ZDIM = 64

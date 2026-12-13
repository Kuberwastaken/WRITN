# Fitting one structure across a sample

[WritnFit.train](../site/js/structure-fit.js) takes labelled 64 × 64 signed fields and a bank of candidate structures with fields in the same coordinates. It returns one id, four deformation parameters and a score. A blank sample or a sample with no characters in common with the bank returns null. Cached bank fields must remain immutable.

The fit uses every available boundary, including counters and detached marks. Each character contributes up to 80 crossings interpolated between grid cells. Centroids, second moments, stroke area and ascent initialise the shared fit. Repeated characters share a vote, and uncertain cuts receive less weight.

Candidates are ranked by sampling both contours against the opposite signed field. This bidirectional comparison penalises a missing bowl even when all the remaining edges match. Six finalists undergo five robust Gauss–Newton steps. A separate horizontal translation per example absorbs differences in crop and advance. The solver removes those translations by Schur complement, leaving four shared unknowns.

| Parameter | Interpretation | Range |
| --- | --- | --- |
| width | Horizontal scale | 0.72–1.38 |
| height | Scale above the baseline | 0.82–1.18 |
| slant | Rightward displacement per em of transformed ascent | −0.34–0.34 |
| weight | Signed expansion radius, em | −0.010–0.020, with tighter erosion limits for thin sources |

The score lies in [0, 1]. Higher values mean closer boundary agreement with smaller deformations. The score is a selection heuristic. One ambiguous character may select a different structure than a full word. The returned id describes the best available starting shape. It cannot establish which design supplied the writing.

## Applying the fit

The current [structure bank](../site/model/structures/bank.json) contains 26 sets of paths and masks derived from [openly licensed sources](../site/model/structures/credits.txt). In the neural lab, a six-letter probe, **anRHog**, estimates a structure from a new style vector. The lab reuses this choice for nearby edits within 0.38 units of Euclidean distance in the first style vector. Each occurrence still receives a fresh prediction. A personal hand can supply its own fit and detailed traces. When a trace is available, its deformation follows the difference between that occurrence and the decoder’s neutral prediction for the same character.

The WebGL writer samples the resulting geometry into 160 × 160 distance maps on hardware that supports a 3,840-pixel texture. The point editor and spacing solver use 64 × 64 samples of those maps. If the hardware limit is lower, the writer uses 64 × 64 throughout. The fitted structure can preserve corners and counters in letters that the base decoder predicts poorly. It also constrains what the lab can invent between two designs.

## Regression test

Run `node tools/structure-fit.js` after installing tools dependencies. On Windows the test rasterises a separate 22-family bank in Chrome. For each of 20 source families it changes the scale, slant, stroke thickness and horizontal crop. The selector recovered the source for 20/20 trials each with **mango**, **hand** and **g**. This is a closed-set synthetic check. Real handwriting or unfamiliar lettering can differ much more.

A 22-character transformed Georgia sample with expected width 1.14, height 0.94, shear 0.13 and radius 0.007 em gave 1.1364, 0.9401, 0.1281 and 0.0066 em. One run took 82 ms cold and 38–39 ms with cached descriptors. Times exclude loading and rasterising bank fields. The production bank uses different source designs.

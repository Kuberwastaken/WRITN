# How WRITN learns a personal typeface

The Teach page uses the same 7,000-step encoder and decoder as earlier WRITN releases. Its new browser trainer fits a second output layer from the examples you provide. The layer learns the errors in the first prediction. The richer model runs locally and takes one linear solve after the initial 30 gradient steps. There is no training service.

## What changes when you write the same letter twice?

The encoder produces a 64-dimensional vote for every example. WRITN groups votes by character, subtracts each group's centre and measures which coordinates tend to move together. If you supply six or more observations beyond the first example of each character, it stores a Cholesky factor of that correlation matrix. The standard deviations are measured separately. With fewer repeats, it uses the population spread.

Every occurrence gets its own draw. For repeated samples the draw mixes independent Gaussian noise at scale 0.8 with correlated noise at scale 0.6. These squared scales sum to one. The variation slider adjusts both components together. Moving another slider preserves the draw. Pressing the reroll control makes a new one.

## Training

1. Teach keeps up to 160 examples, taking the most confident instance of each character first. An encoder trust score, the square root of the recognition probability floored at 0.04 and an inverse count per character determine the initial style. This limits the influence of frequent letters in prose.
2. Each character gets one representative. WRITN finds the weighted centre of its 64 × 64 signed distance fields and chooses the sample with the smallest squared distance divided by its confidence weight. Using a real target protects thin strokes that could disappear during averaging.
3. Adam adapts the four style vectors and three decoder modulation layers to those representatives. Mini-batches sample up to 24 distinct characters without replacement. The loss combines distance, ink, edge slope and a penalty for drifting from the initial style. This stage writes all characters, including those the user never showed.
4. The decoder predicts the representatives again. Each row of X contains the 48 learned character embedding coordinates, their 48 squares and 32 pooled hidden activations. Each block is normalised by its root mean square, then the whole row is scaled by 1/√128. R contains the differences between target and prediction at all 4,096 positions.
5. The new regression layer has weights W = Xᵀ (X Xᵀ + Λ)⁻¹ R. The diagonal regulariser is 0.003 divided by the squared average confidence weight for that character. A double-precision Cholesky solve handles at most 80 equations. TensorFlow.js computes the final matrix multiplication. Finishing early skips this step.
6. For an observed character, the decoder adds X(current style, character) W to its freshly generated field. A hidden activation changes with the style, so the correction can change too. For other characters WRITN uses the first stage alone. Fitting this correction replaces the previous 260 additional gradient steps.

## Files and compatibility

The existing version 1 JSON format keeps the model step, four style vectors, rhythm, spread and modulation weight differences. A new optional **detail** object contains the observed character string and **f16**, a base64 encoding of the 128 × 4,096 row-major binary16 weights. An optional **basis** holds the transposed 64 × 64 variation factor. Files with the earlier **own** branch still load. Older readers ignore the new keys and lose the extra detail and correlated motion. A file from a different base checkpoint is rejected.

A file contains no original image, text passage or table of outlines. A learned model can still reconstruct a close approximation of supplied letters. Treat a style based on private handwriting as personal data.

## Reproduce the comparison

With Chrome and the three named Windows typefaces installed, run from the repository root with the original commit available.

~~~sh
cd tools
npm ci
node neural-bench.js --baseline
node neural-bench.js
npm test
~~~

The benchmark loads the model implementation at commit ead16c4 for the baseline. Each run uses the same quantised checkpoint, seed, WebGL backend and rasteriser. It fits the 22 characters in **aegnorstdhybkSRHEAGM25** from each typeface and holds back the other 40 ASCII letters and digits. The metric is mean intersection over union of predicted and target positive pixels per character at the central style, before random variation. Held-out here refers to the browser fitting step. This test makes no claim about which families were in the original base training corpus.

| Source | Shown, previous | Shown, current | Held back, previous | Held back, current | Time, previous | Time, current |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Georgia | 84.92% | 90.26% | 65.06% | 65.06% | 14.14 s | 4.02 s |
| Segoe Script | 85.49% | 95.29% | 33.63% | 33.63% | 11.47 s | 1.06 s |
| Impact | 91.88% | 92.58% | 80.26% | 80.26% | 10.40 s | 1.09 s |

The gain is in fidelity to supplied examples. Transfer to unseen letters is unchanged on these three clean samples and still weak for the script. This small development benchmark does not establish general handwriting accuracy. Timing includes shader compilation for the first face and excludes model loading. A typical saved style in this comparison grew from 1.39 MB to 2.09 MB. Reopening the new files changed shown-character overlap by less than 0.1 percentage point.

The benchmark also checks malformed imports, legacy loading, early finish, repeat variation and tensor disposal. The existing integration suite checks photo alignment, actual cursive examples, variation between four repeated letters, export and the five Matter studies.

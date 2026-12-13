# How an e changes between two neighbours

The phrase decoder asks the network how to move the ink of an occurrence toward a nearby opening and away from a collision. It makes one adjustment in the model’s style space before laying out the passage. Layout can then fit the changed shapes together.

## Calling the phrase decoder

Load TensorFlow.js, the WRITN model, the shared word analysis script and then [coarticulation.js](../site/js/coarticulation.js). Pass a loaded model and a live WritnHand instance.

~~~js
const letters = await WritnPhrase.decode(model, hand, 'wew', {
  seed: 42,
  context: 1,
  pace: [0.1, 0.7, 0.4],
  observed: 'e'
});
~~~

The result has one slot per UTF-16 code unit. Whitespace and unsupported characters yield null. Each other slot contains the character, its 64 × 64 signed distance field, the predicted advance in em, a scale, a downward offset in em and extra slant. The keys are ch, field, adv, scale, dy and slant. A positive slant moves the top of the letter rightward. Each decoder call owns its buffers. Keep the hand alive until the promise settles.

| Input | Effect |
| --- | --- |
| seed | Defaults to 42. Sets the phase of the pressure and movement cycles along the line. Changing an adjacent letter at the same index leaves that phase alone. |
| context | Clamped to 0–2. Zero decodes the hand directly with neutral transforms. One is the default. Two exaggerates the response within the movement and ink limits. |
| pace | One number per text index, from −1 for deliberate to +1 for fast. Missing values mean neutral. |
| observed | Characters to protect. Their allowed latent movement is multiplied by 0.7. Scale, vertical offset and extra slant stay responsive. Omission uses the hand’s recorded training characters. An empty string removes protection. |

## From local shape to a new drawing

1. Decode each distinct character once in the current hand. Find the left and right zero crossings of each row, interpolating between samples. The resulting profiles reflect the learned corrections in the personal hand.
2. Compare facing edges wherever two adjacent characters have ink on the same row. The 90th percentile of the separation needed to avoid contact gives a robust placement estimate. Relative to that estimate, a gap under 0.047 em applies inward pressure. Wider openings apply outward pressure. Both sides of a letter contribute to one pressure map.
3. Differentiate the sum of pressure times field value with respect to a shared 64-dimensional displacement of the four decoder style vectors. This vector-Jacobian product identifies which coupled changes to the entire shape the current decoder can make. The gradient runs through the matching personal adapter, including the detail head for taught characters. Model weights remain fixed.
4. Combine that direction with the existing learned style axes. For example, wide neighbours compress the middle letter and openings near the top encourage a change in lean. A weighted combination of current, previous and upcoming pace changes width, joining, contrast and slant. The built-in word lexicon, capitals and punctuation influence stress. Repeated letters alternate pressure, and a word’s starting and finishing strokes get more ornament.
5. Decode each occurrence at its new position in style space. If its ink area falls outside 62–162% of the neutral area or its overlap drops below a context-dependent floor, step back along the signed-field difference. The last fallback is the hand’s neutral prediction. This catches extreme erosion or swelling. It cannot repair a missing or illegible neutral letter.

This is a differentiable constraint on an existing character model. The pressure rules, rhythm and small English lexicon are hand-designed. They cannot infer a writer’s intent, and the system has no training corpus of word-level pen movements. The seed gives repeatable controls. Numerical results can vary with backend and hardware.

## What changes in practice

Run `npm ci` in tools once and then `node coarticulation.js` with Chrome installed. The table reports the percentage of differing ink, measured as 100 × (1 − intersection over union) of the positive field samples of the middle **e**. The measurements precede placement, scale, shear and fusion. All examples use seed 42 and context 1.

| Checkpoint style | iei versus wew | wew slow versus fast | wew versus neutral | wew with e protected versus neutral |
| --- | ---: | ---: | ---: | ---: |
| Spectral | 11.11% | 28.48% | 20.43% | 13.95% |
| Pacifico | 12.16% | 32.64% | 29.41% | 19.89% |
| Abril Fatface | 9.54% | 29.88% | 14.80% | 9.23% |
| Anonymous Pro | 15.26% | 20.31% | 17.73% | 14.73% |

In the first comparison only the two neighbours change. In the second, pace changes from −1 to +1 throughout. The last two columns compare the same contextual output settings with and without protection against the plain decoder. The scores quantify sensitivity. They do not establish readability or aesthetic quality.

The browser test also checks determinism during concurrent decoding, exact neutral placement, unsupported input, area bounds across the 80 supported characters, a newly trained hand, and tensor cleanup.

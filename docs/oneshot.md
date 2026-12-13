# Teaching from one word

On [Teach](../site/teach/index.html), draw a word, upload a picture with its transcription, or try the built-in “hello”. WRITN uses the transcript to align the letters. It asks for a selection check if that alignment is incomplete or especially uncertain. Remove mismatched cuts before retraining by tapping their labels.

The built-in demo composes a single example from the bundled handwriting, then reads its image through the same path as an upload. Only the letters in that word reach the adaptation step. The separate full handwriting example uses all available letters.

## What changes with a short sample

If the selection has eight or fewer distinct characters, Teach freezes the shared decoder and adjusts the four style vectors for ten steps at 35% of the standard style learning rate. The usual residual fit then studies only the supplied characters. More extensive examples use the regular training recipe. Eight is a design choice to limit overfitting on a single short word.

Teach first looks for a preview word whose letters are absent from the sample even ignoring case. If necessary it tries different cases, then individual missing characters. When the sample covers every character, it simply offers other words. The live readout always compares exact characters, including case. It reports the characters shown to the personal adapter. The underlying model has already learned all supported characters in other styles.

The reference image is displayed for comparison during the session. The saved style contains model parameters and controls. Reopening it does not restore the reference image.

## Small transfer check

In a local Chrome run, each adaptation used only `hello` and generated the other 22 lowercase letters. The font references came from installed fonts. Overlap is the mean intersection over union of positive field pixels, measured against the held-out characters. Confidence is the WRITN recognizer’s mean probability of the intended character, measured on generated fields. This is a diagnostic from the same network, not an independent readability score.

| Reference | Standard overlap | Short sample overlap | Standard confidence | Short sample confidence |
| --- | ---: | ---: | ---: | ---: |
| Georgia | 73.5% | 72.3% | 98% | 98% |
| Segoe Script | 31.1% | 33.5% | 45% | 73% |
| Impact | 78.6% | 78.6% | 67% | 76% |
| Bundled handwriting | — | — | 42% | 75% |

Results are from a single run with stochastic adaptation. They show a tradeoff, including lower overlap on Georgia. The handwritten example has no target image for the other characters in this check. A single word leaves many details uncertain. Supply more letters when those details matter.

To repeat the check, install the three named fonts and Chrome, run `npm ci` inside `tools`, then enable the comparison in PowerShell.

```powershell
$env:COMPARE = '1'
$env:ONLY_TEACH = '1'
node teach-library.js
```

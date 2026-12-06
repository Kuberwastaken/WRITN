"""Write site/credits.html: every family the model was trained on, with its licence.   python credits.py --data DATA"""
import argparse, html, json
from pathlib import Path
from data import held_out
ap = argparse.ArgumentParser(); ap.add_argument("--data", type=Path, required=True); a = ap.parse_args()
f = {}
for i in json.loads((a.data / "fonts.json").read_text()): f[i["family"]] = i
seen = sorted(k for k in f if not held_out(k)); held = sorted(k for k in f if held_out(k)); other = sorted(k for k in seen if f[k]["license"] != "OFL")
name = {"OFL": "SIL Open Font License 1.1", "APACHE2": "Apache License 2.0", "UFL": "Ubuntu Font Licence 1.0"}
row = lambda ks: ", ".join(f'<a href="https://fonts.google.com/specimen/{html.escape(k.replace(" ", "+"))}">{html.escape(k)}</a>' for k in ks)
Path(__file__).parent.parent.joinpath("site/credits.html").write_text(f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>WRITN credits</title><link rel="icon" href="icon.svg"><link rel="stylesheet" href="writn.css">
<style>main {{ max-width: 80ch; padding-block: 40px 70px; }} h1 {{ font-size: 40px; letter-spacing: -.02em; margin: 0 0 18px; }} h2 {{ font-size: 21px; margin: 36px 0 8px; }} p + p {{ margin-top: 10px; }} .list {{ font-size: 14px; line-height: 1.7; }} .list a {{ text-decoration: none; }} .list a:hover {{ text-decoration: underline; }}</style></head>
<body><header class="bar wrap"><a href="./">WRITN</a><nav><a href="teach/">Teach</a></nav></header><main class="wrap"><h1>Credits and licences</h1>
<p>The model learned what letters can look like from {len(seen):,} typeface families that their designers released for anyone to use, collected by <a href="https://github.com/google/fonts">Google Fonts</a>. WRITN contains none of their font files. Without their work there would be nothing to learn from.</p>
<p>The family names on the map and the ruler say where in the style space you are. What you see there is the model’s own writing, and not those typefaces.</p>
<h2>Running in your browser</h2><p><a href="https://github.com/tensorflow/tfjs">TensorFlow.js</a> 4.22.0, Apache License 2.0.</p>
<h2>Looked at closely</h2><p><a href="https://katagami.kevinliu.studio">Katagami</a> by Kevin Liu, for a site whose first screen is the instrument. Zach Reich’s generative type, fofr’s Typographic room, PLANT_UEKI’s type-edfc. No code or artwork of theirs is used.</p>
<h2>Trained on</h2><p>Under the SIL Open Font License 1.1, except {", ".join(html.escape(k) + " (" + name.get(f[k]["license"], f[k]["license"]) + ")" for k in other)}.</p><p class="list">{row(seen)}</p>
<h2>Kept aside for testing</h2><p>The model never trained on these. The results on the front page come from them.</p><p class="list">{row(held)}</p></main></body></html>
""", encoding="utf8")
print(len(seen), "trained", len(held), "held out", len(other), "not OFL")

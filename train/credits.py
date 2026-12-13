"""Rebuild the searchable source register with python credits.py --data DATA."""
import argparse
import html
import json
from pathlib import Path

SITE = Path(__file__).resolve().parents[1] / "site"
LICENSES = {"OFL": "SIL Open Font License 1.1", "APACHE2": "Apache License 2.0",
            "UFL": "Ubuntu Font Licence 1.0"}


def links(names):
    return "\n".join(
        f'<a href="https://fonts.google.com/specimen/{html.escape(k.replace(" ", "+"))}">{html.escape(k)}</a>'
        for k in names
    )


def render(seen, held, licenses):
    exceptions = [
        f"{html.escape(k)} ({html.escape(LICENSES.get(licenses[k], licenses[k]))})"
        for k in seen if licenses[k] != "OFL"
    ]
    exception_text = ""
    if exceptions:
        exception_text = f"""<details><summary>{len(exceptions)} exceptions to the SIL Open Font License 1.1</summary>
<p>{", ".join(exceptions)}.</p></details>"""
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Credits and licences · WRITN</title>
<meta name="description" content="The lettering, libraries and artists behind WRITN. Search the training and evaluation families.">
<link rel="icon" href="icon.svg">
<link rel="stylesheet" href="writer.css">
<link rel="stylesheet" href="about.css">
</head>
<body>
<script src="js/masthead.js" data-page="Credits"></script>
<main class="register">
<section class="spread">
  <h1>Credits and <em>licences</em></h1>
  <div class="copy">
    <p>WRITN learned from {len(seen):,} typeface families released under open licences and collected by <a href="https://github.com/google/fonts">Google Fonts</a>. Thank you to the designers who made that possible.</p>
    <p>Names on the <a href="lab.html#map">style map</a> indicate where a sample sits in the model. WRITN draws the letters you see there.</p>
    <div class="reading"><a href="#families">Search families ↓</a><a href="about.html#sources">Reference words ↗</a></div>
  </div>
</section>
<section class="spread">
  <h2>Sources and <em>influences</em></h2>
  <div class="copy">
    <p>Some of the outlines that guide the writer come from open typefaces. See the separate <a href="model/structures/credits.txt">outline sources and licences</a> for these designs. The handwriting in Ballpoint is Kuber Mehta’s.</p>
    <p><a href="https://github.com/tensorflow/tfjs">TensorFlow.js</a> 4.22.0 runs the network in your browser under the Apache License 2.0.</p>
    <p>Kevin Liu’s <a href="https://katagami.kevinliu.studio">Katagami</a>, Zach Reich’s generative type, fofr’s Typographic Room and PLANT_UEKI’s type-edfc inspired the experiments here. Their artwork and code stay with their projects.</p>
  </div>
</section>
<section id="families">
  <div class="spread">
    <h2>Family <em>index</em></h2>
    <div><label for="find">Search by name <input type="search" id="find" placeholder="e.g. Shrikhand" autocomplete="off"></label>
    <output id="count" aria-live="polite"></output></div>
  </div>
  <h3>Training families</h3>
  <p>The SIL Open Font License 1.1 applies to these families unless listed below.</p>
  {exception_text}
  <div class="list" id="training">{links(seen)}</div>
  <h3>Evaluation families</h3>
  <p>These {len(held):,} families were set aside when training the base network.</p>
  <div class="list" id="evaluation">{links(held)}</div>
</section>
</main>
<footer><span>WRITN by <a href="https://kuber.studio">Kuber Mehta</a></span><nav><a href="about.html">About</a><a href="spec.html">Specification</a><a href="https://github.com/Kuberwastaken/WRITN">GitHub ↗</a></nav></footer>
<script>
const search=document.querySelector('#find');
const groups=['training','evaluation'].map(id=>Array.from(document.getElementById(id).children));
function filterFamilies(){{
  const term=search.value.trim().toLowerCase();
  const counts=groups.map(group=>group.filter(link=>{{
    link.hidden=!link.textContent.toLowerCase().includes(term);
    return !link.hidden;
  }}).length);
  document.getElementById('count').textContent=counts[0]+' training · '+counts[1]+' evaluation';
}}
search.addEventListener('input',filterFamilies);
filterFamilies();
</script>
</body>
</html>
"""


if __name__ == "__main__":
    from data import held_out
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True)
    dataset = parser.parse_args().data
    rows = json.loads((dataset / "fonts.json").read_text(encoding="utf8"))
    licenses = {row["family"]: row["license"] for row in rows}
    seen = sorted(k for k in licenses if not held_out(k))
    held = sorted(k for k in licenses if held_out(k))
    (SITE / "credits.html").write_text(render(seen, held, licenses), encoding="utf8", newline="\n")
    print(len(seen), "trained", len(held), "held out")

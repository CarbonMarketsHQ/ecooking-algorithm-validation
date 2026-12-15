"""Build the designed PDF of the package document, in the design of the study's final report.

    python3 build/build_pdf.py            (needs WeasyPrint: pip install weasyprint)

The text comes from doc/package.md and the tables from the package's source files, through the same parser and
table builders as build.py, so the PDF, the Word file and the website say the same thing. The design is the final
report's (build/design/report.css: Source Serif 4, Instrument Sans and Spline Sans Mono on a white page), with a few
additions for a short document in build/design/package.css. WeasyPrint paginates the whole document from the two
stylesheets. Nothing is laid out page by page.

Output: dist/validating-metered-electric-cooking-calculations.pdf and the HTML it was made from.
"""
import html
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import build as B  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DESIGN = ROOT / "build" / "design"
OUT = B.DIST / "pdf"
NAME = "validating-metered-electric-cooking-calculations.pdf"
esc = lambda s: html.escape(str(s), quote=False)

DATE = "December 2026"
RUNNING_FOOT = "Validating metered electric-cooking calculations"
TITLE_LINES = ["Validating metered"]
TITLE_HIGHLIGHT = "electric-cooking calculations"
PANEL_LABEL = "The verifier's five steps"
STEPS = [("Freeze", "Record the system | and its settings"),
         ("Run the vectors", "Test cases with | known answers"),
         ("Replay", "Recalculate devices | from raw readings"),
         ("Decide", "Apply the pass mark | and grade each stage"),
         ("Re-test", "Repeat after | material changes")]
BACK_TEXT = "Open test cases, a graded checklist and a procedure for checking the software behind metered cooking credits."

# Step icons, drawn about a centre at 0,0 within +-18 units, in the style of the report's cover chain. INK and LIME are
# replaced per tile: a padlock, four test tiles, a recalculation loop, a shield with a tick, two arrows in a cycle.
ICONS = [
    '<rect x="-12" y="-3" width="24" height="18" rx="2.5"/><path d="M-7.5,-3 V-8.5 A7.5,7.5 0 0 1 7.5,-8.5 V-3"/>'
    '<circle cx="0" cy="6" r="2.4" fill="LIME" stroke="none"/>',
    '<rect x="-15" y="-15" width="13" height="13" rx="2"/><rect x="2" y="-15" width="13" height="13" rx="2"/>'
    '<rect x="-15" y="2" width="13" height="13" rx="2"/><rect x="2" y="2" width="13" height="13" rx="2" fill="LIME" stroke="none"/>',
    '<path d="M13,0 A13,13 0 1 1 7.6,-10.5"/><path d="M7.6,-17 V-10.5 H14"/><path d="M-5,0.5 L-1.5,4 L5,-3" stroke="LIME" stroke-width="2.4"/>',
    '<path d="M0,-16 L13,-11 V0 C13,8.5 7.5,13.5 0,17 C-7.5,13.5 -13,8.5 -13,0 V-11 Z"/>'
    '<path d="M-6,0 L-1.5,5 L7,-5" stroke="LIME" stroke-width="2.4"/>',
    '<path d="M-13,-1 A13,13 0 0 1 10.5,-7.6"/><path d="M11,-14 V-7.3 H4.3"/><path d="M13,1 A13,13 0 0 1 -10.5,7.6"/>'
    '<path d="M-11,14 V7.3 H-4.3"/><circle cx="0" cy="0" r="2.6" fill="LIME" stroke="none"/>',
]


def chain_svg():
    n = len(ICONS)
    w, cy = 120 * n, 38
    out = [f'<svg class="cv-chain" viewBox="0 0 {w} 76" xmlns="http://www.w3.org/2000/svg" fill="none" '
           'stroke-linecap="round" stroke-linejoin="round">']
    for k, icon in enumerate(ICONS):
        cx = 60 + 120 * k
        last = k == n - 1
        tile, ink, lime = ("#d4ee40", "#131c13", "#131c13") if last else ("#161d16", "#eaeee7", "#d4ee40")
        out.append(f'<rect x="{cx - 31}" y="{cy - 31}" width="62" height="62" rx="11" fill="{tile}" '
                   f'stroke="{"#d4ee40" if last else "#334033"}" stroke-width="1"/>')
        out.append(f'<g transform="translate({cx},{cy})" stroke="{ink}" stroke-width="1.6">'
                   + icon.replace("LIME", lime) + "</g>")
        if not last:
            a, b = cx + 37, cx + 83
            out.append(f'<path d="M{a},{cy} H{b}" stroke="#4d5a4d" stroke-width="1.2" stroke-dasharray="2 3.5"/>'
                       f'<path d="M{b - 4},{cy - 4} L{b},{cy} L{b - 4},{cy + 4}" stroke="#7d887a" stroke-width="1.2"/>'
                       f'<circle cx="{(a + b) / 2 - 2}" cy="{cy}" r="2.6" fill="#d4ee40"/>')
    out.append("</svg>")
    return "".join(out)


# ---------------------------------------------------------------- inline text

URL = re.compile(r"(?<![(\"=])\bhttps?://[^\s)<]+[^\s)<.,;:]")
LINK = re.compile(r"\[([^\]]+)\]\((https?://[^)\s]+|#[^)\s]+)\)")


def inline(s):
    """Markdown bold and links, and bare URLs, as HTML."""
    parts, last = [], 0
    for m in LINK.finditer(s):
        parts.append(("t", s[last:m.start()]))
        parts.append(("a", m.group(1), m.group(2)))
        last = m.end()
    parts.append(("t", s[last:]))
    out = []
    for p in parts:
        if p[0] == "a":
            out.append(f'<a href="{html.escape(p[2])}">{esc(p[1])}</a>')
        else:
            t = esc(p[1])
            t = URL.sub(lambda m: f'<a class="url" href="{m.group(0)}">{m.group(0)}</a>', t)
            out.append(t)
    return re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", "".join(out))


def cell(text):
    lines = [x for x in str(text).split("\n")]
    out, items = [], []
    for ln in lines:
        if ln.startswith("• "):
            items.append(f"<li>{inline(ln[2:])}</li>")
            continue
        if items:
            out.append(f"<ul>{''.join(items)}</ul>"); items = []
        if ln.strip():
            out.append(f"<p>{inline(ln)}</p>")
    if items:
        out.append(f"<ul>{''.join(items)}</ul>")
    return "".join(out)


def table(spec, label):
    total = sum(spec["widths"])
    cols = "".join(f'<col style="width:{100 * w / total:.1f}%">' for w in spec["widths"])
    head = "".join(f"<th>{esc(x)}</th>" for x in spec["header"])
    sh = set(spec.get("shade", ()))
    rows = "".join((' <tr class="req">' if k in sh else "<tr>") + "".join(f"<td>{cell(c)}</td>" for c in row) + "</tr>"
                   for k, row in enumerate(spec["rows"]))
    note = f'<p class="source">{inline(spec["note"])}</p>' if spec.get("note") else ""
    cap = (f'<p class="caption">{f"<span class=cap-label>Table {esc(label)}</span>" if label else ""}'
           f'<span class="cap-title">{inline(spec["cap"])}</span></p>')
    size = sum(len(str(c)) for r in spec["rows"] for c in r)
    keep = " keep" if len(spec["rows"]) <= 6 and size < 1200 else ""  # a short table is never split across pages
    return (f'<div class="table-block{keep}">{cap}<table class="t"><colgroup>{cols}</colgroup>'
            f"<thead><tr>{head}</tr></thead><tbody>{rows}</tbody></table>{note}</div>")


# ---------------------------------------------------------------- body

def body_html(blocks):
    nums = B.number_tables(blocks)
    out, open_sec, first = [], False, True
    for b in blocks:
        kind = b[0]
        if kind == "h1":
            if open_sec:
                out.append("</section>")
            title = b[1]
            m = re.match(r"^(\d+)\.\s+(.*)$", title)
            num, name = (m.group(1), m.group(2)) if m else ("", title)
            hid = f"sec-{num}" if num else re.sub(r"\W+", "-", title.lower()).strip("-")
            cls = "sec first" if first else "sec"
            first = False
            opnum = f'<span class="op-num">{int(num):02d}</span>' if num else ""
            out.append(f'<section class="{cls}" data-h1="{hid}"><div class="opener{"" if num else " front"}"><div class="op-row">{opnum}'
                       f'<h1 id="{hid}" data-run="{esc(name)}" data-bm="{esc(title)}">{esc(name)}</h1></div></div>')
            open_sec = True
        elif kind == "h2":
            m = re.match(r"^(\d+\.\d+)\s+(.*)$", b[1])
            num, name = (m.group(1), m.group(2)) if m else ("", b[1])
            hid = "s" + num.replace(".", "-") if num else re.sub(r"\W+", "-", b[1].lower()).strip("-")
            hn = f'<span class="hn">{esc(num)}</span>' if num else ""
            out.append(f'<h2 id="{hid}" data-bm="{esc(b[1])}">{hn}{esc(name)}</h2>')
        elif kind == "p":
            out.append(f"<p>{inline(b[1])}</p>")
        elif kind == "ul":
            out.append("<ul>" + "".join(f"<li>{inline(x)}</li>" for x in b[1]) + "</ul>")
        elif kind == "dir":
            name, arg = b[1], b[2]
            if name in ("table", "mdtable"):
                out.append(table(B.table_spec(b), nums[B.table_key(b)]))
            elif name == "references":
                out.append('<div class="references">' + "".join(f'<p class="ref">{inline(r)}</p>' for r in B.references()) + "</div>")
            elif name == "include":
                text = (ROOT / arg).read_text(encoding="utf-8")
                _, inc = B.parse("---\n{}\n---\n" + re.sub(r"^#.*\n", "", text))
                out.append(body_html(inc).replace("</section>", ""))
            elif name == "keyfigs":
                figs = [x.split("|") for x in arg.split(";")]
                out.append('<div class="keyfigs">' + "".join(
                    f'<div class="kf"><span class="kf-n">{esc(n.strip())}</span><span class="kf-t">{esc(t.strip())}</span></div>'
                    for n, t in figs) + "</div>")
            elif name == "box":
                title, _, text = arg.partition(" | ")
                out.append(f'<aside class="box"><div class="box-head"><span class="box-title">{esc(title.strip())}</span></div>'
                           f"<p>{inline(text.strip())}</p></aside>")
            # other directives (the full vector listing) are for the website only
    if open_sec:
        out.append("</section>")
    return "\n".join(out)


def logo(src, h, alt):
    return f'<img src="{Path(src).as_uri()}" alt="{esc(alt)}" style="height:{h}">'


def logo_row(scale=1.0):
    img = ROOT / "doc" / "images"
    return (f'<div class="logos"><div class="lg"><span class="lg-lab">Developed by</span><div class="lg-row">'
            f'{logo(img / "cmhq.png", f"{7.4 * scale:.1f}mm", "CarbonMarketsHQ")}</div></div>'
            f'<div class="lg"><span class="lg-lab">Supported by</span><div class="lg-row">'
            f'{logo(img / "mecs-ukid.png", f"{9.6 * scale:.1f}mm", "Modern Energy Cooking Services with UK International Development")}</div></div></div>')


def main():
    meta, blocks = B.parse((ROOT / "doc" / "package.md").read_text(encoding="utf-8"))
    OUT.mkdir(parents=True, exist_ok=True)
    stats = meta.get("cover_stats", [])
    cover = (f'<section class="cover"><div class="cv-top"><div class="cv-date"><i class="sq"></i>{esc(DATE)}</div>'
             f'<img class="cv-mark" src="{(ROOT / "doc" / "images" / "opencook-mark.svg").as_uri()}" alt="OpenCook"></div>'
             f'<h1 class="cv-title" data-bm="{esc(meta["title"])}">' + "".join(f'<span class="ln">{esc(l)}</span>' for l in TITLE_LINES)
             + f'<span class="hl">{esc(TITLE_HIGHLIGHT)}</span></h1>'
             f'<p class="cv-sub">{esc(meta["subtitle"])}</p><p class="cv-auth">{esc(meta["audience"])}</p>'
             f'<div class="cv-panel"><div class="panel-label lime"><i class="dot"></i>{esc(PANEL_LABEL)}</div>{chain_svg()}'
             '<table class="cv-steps"><tr>' + "".join(
                 f'<td><span class="n">{k:02d}</span><span class="s">{esc(a)}</span><span class="d">{"<br>".join(esc(x) for x in d.split(" | "))}</span></td>'
                 for k, (a, d) in enumerate(STEPS, 1)) + '</tr></table>'
             '<p class="cv-stats">' + '<span class="sep">·</span>'.join(
                 f'<span class="v">{esc(v)}</span> {esc(l)}' for v, l in stats) + '</p>'
             f'</div>{logo_row()}</section>')
    imprint_rows = [(k, inline(v)) for k, v in meta.get("imprint", {}).items()]
    imprint = (f'<section class="imprint"><p class="im-title">{esc(meta["title"])}</p><p class="im-sub">{esc(meta["subtitle"])}</p>'
               f'<div class="im-bottom"><table class="im-list">' + "".join(f"<tr><th>{esc(a)}</th><td>{b}</td></tr>" for a, b in imprint_rows)
               + f'</table>{logo_row(0.85)}</div></section>')
    back = (f'<section class="back"><div class="bk-panel"><div class="panel-label lime"><i class="dot"></i>{esc(PANEL_LABEL)}</div>'
            f'<div class="bk-text"><p class="bk-t1">{esc(meta["title"])}</p><p class="bk-t2">{esc(BACK_TEXT)}</p>'
            f'<p class="bk-url">{esc(meta.get("repository", ""))}<br>{esc(meta.get("video", ""))}</p></div></div>'
            f'<div class="bk-foot">{logo_row()}</div></section>')
    doc = f"""<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8">
<title>{esc(meta["title"])}</title>
<meta name="author" content="CarbonMarketsHQ">
<meta name="description" content="{esc(meta["subtitle"])}">
<link rel="stylesheet" href="{(DESIGN / "report.css").as_uri()}">
<link rel="stylesheet" href="{(DESIGN / "package.css").as_uri()}">
<style>@page {{ @bottom-left {{ content: "{esc(RUNNING_FOOT)}"; }} }}</style>
</head><body>
{cover}
{imprint}
<div class="main">
{body_html(blocks)}
</div>
{back}
</body></html>"""
    (OUT / "package.html").write_text(doc, encoding="utf-8")
    from weasyprint import HTML
    pdf = HTML(string=doc, base_url=str(DESIGN)).write_pdf()
    target = B.DIST / NAME
    target.write_bytes(pdf)
    print(f"Built {target}")


if __name__ == "__main__":
    main()

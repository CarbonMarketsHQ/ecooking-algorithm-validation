"""Build the package document and the companion website from the package's source files.

Everything a reader sees comes from the files under checklist/, vectors/, procedure/,
sources/, demonstration/, site/ and doc/package.md. A clause reference is therefore right in the
document and the website, or wrong in both.

Run from the package root:
  python3 build/build.py                       # document with a plain A4 layout, and the site
  python3 build/build.py --template base.docx  # document on a house template (styles kept, body replaced)

Outputs go to dist/: ecooking-algorithm-validation.docx, site/ and data/.
"""

import argparse
import html
import json
import re
import shutil
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
VERSION = (ROOT / "VERSION").read_text().strip()


def load(rel):
    return yaml.safe_load((ROOT / rel).read_text())


VECTORS = [yaml.safe_load(p.read_text()) for p in sorted((ROOT / "vectors").glob("*.yaml"))]
VFILES = {v["id"]: p.name for v, p in zip(VECTORS, sorted((ROOT / "vectors").glob("*.yaml")))}
CHECKLIST = load("checklist/checklist.yaml")["rows"]
EVIDENCE = load("checklist/evidence-package.yaml")
LEVELS = load("checklist/levels.yaml")
PROCEDURE = load("procedure/procedure.yaml")
SOURCES = load("sources/sources.yaml")
GS11817 = load("demonstration/gs11817-recomputation/results.yaml")
BOUNDARY = load("demonstration/mecd-v2.0-implementation/layer1-boundary.yaml")
AUDIENCES = load("site/audiences.yaml")
GSMAP = load("checklist/gs-consultation.yaml")["rows"]
BASIS = {"documented-failure": "Documented failure", "clause-derived": "Clause-derived", "proposal": "Study proposal"}


# ---------------------------------------------------------------- formatting helpers

def fmt(v):
    """Render a YAML value compactly for a table cell."""
    if isinstance(v, bool):
        return "true" if v else "false"
    if v is None:
        return "no record"
    if isinstance(v, (int, float, str)):
        return str(v)
    if isinstance(v, list):
        if not v:
            return "none"
        return "; ".join(fmt(x) for x in v)
    if isinstance(v, dict):
        return ", ".join(f"{k} {fmt(x)}" if isinstance(x, (dict, list)) else f"{k}: {fmt(x)}" for k, x in v.items())
    return str(v)


def lines(d):
    return "\n".join(f"{k}: {fmt(x)}" for k, x in d.items()) if d else "none"


def evidence_items():
    items = []
    for part in ("handover_1", "handover_2"):
        for it in EVIDENCE[part]["items"]:
            items.append((part, it))
    for it in EVIDENCE["project_documents"]:
        items.append(("project_documents", it))
    return items


EVID = {it["id"]: it["name"] for _, it in evidence_items()}


# ---------------------------------------------------------------- tables, shared by document and site

def t_levels():
    header = ["Stage", "Level 0", "Level 1", "Level 2", "Level 3"]
    rows = []
    for s in LEVELS["stages"]:
        cells = [s["stage"]]
        for lv in "0123":
            txt = s["descriptors"][lv]
            ev = s.get("evidenced_by", {}).get(lv)
            cells.append(txt + (f"\nRows {', '.join(map(str, ev))}" if ev else ""))
        rows.append(cells)
    rows.append(["Output format"] + [LEVELS["output_format"][lv] for lv in "0123"])
    names = ", ".join(f"Level {l['level']} {l['name'].lower()}" for l in LEVELS["levels"])
    return dict(cap="Grading scale: the final report's level descriptors and the checklist rows that evidence them", header=header,
                rows=rows, widths=[1.1, 1.25, 1.25, 1.35, 1.35], size=8,
                note=f"Sources: Prajapati et al. (2026), Section 2.2 and Figure 1 ({names}). The rows listed under each descriptor are this package's proposal.")


def t_checklist():
    header = ["#", "Stage", "Requirement", "Status and basis", "Items", "Test and proposed acceptance", "Vectors"]
    rows = []
    shade = []
    for i, r in enumerate(CHECKLIST):
        basis = r["status"]
        if r["clause"] != "No clause":
            basis += "\n" + r["clause"].replace("MECD v2.0 ", "MECD ")
        if r.get("gs_consultation"):
            basis += "\nGS consultation " + ", ".join(r["gs_consultation"])
        if r["status"] == "Required":
            shade.append(i)
        rows.append([str(r["row"]), r["stage"], r["requirement"], basis, ", ".join(r["evidence"]),
                     f"{r['test']}\nAccept: {r['acceptance']}", ", ".join(r["vectors"]) or "None"])
    return dict(cap="Graded checklist for metered electric-cooking dMRV", header=header, rows=rows, shade=shade,
                widths=[0.3, 0.95, 1.45, 1.15, 0.6, 2.35, 0.7], size=7.5,
                note="Rows and requirement wording as in Prajapati et al. (2026), Table 17. Shaded rows are Required by MECD: a failure is a nonconformity. A Conditional row is a nonconformity where its condition applies. A Proposed row is reported as a gap and does not change the grade until a programme adopts it. GS consultation: clauses of Gold Standard's draft requirements for digital MRV solutions (22 October 2026), not adopted. Evidence items as in Annex A. Acceptance criteria are proposals for consultation.")


def t_vectors():
    header = ["Vector", "What it tests", "Basis", "Clauses", "Cases", "Rows"]
    rows = []
    for v in VECTORS:
        counts = {}
        for c in v["cases"]:
            counts[c["status"]] = counts.get(c["status"], 0) + 1
        mix = ", ".join(f"{n} {s}" for s, n in sorted(counts.items()))
        rows.append([f"{v['id']}\n{v['title']}", v["tests"], BASIS[v["basis"]],
                     "\n".join(c["ref"].replace("MECD v2.0 ", "") for c in v["clauses"]),
                     f"{len(v['cases'])}\n({mix})", ", ".join(map(str, v["checklist_rows"]))])
    return dict(cap="Test vectors", header=header, rows=rows, widths=[1.35, 2.3, 0.85, 1.15, 0.75, 0.45], size=7.5,
                note="L1: raw telemetry to device energy (MECD §14.4.2.3). L2: device energy to emission reductions (§14.1.3(e)). Every vector applies to MECD v2.0 and v2.1, and clause references are to v2.0 unless stated: v2.1 keeps the numbers. Case status: fixed means the methodology fixes the expected output, declared means it follows the developer's declared reading or value, and proposal means the case tests a study proposal.")


def open_questions():
    out = []
    for v in VECTORS:
        for q in v.get("open_questions", []):
            out.append((q, v))
    return sorted(out, key=lambda x: x[0]["id"])


def t_open_questions():
    header = ["#", "Vector", "Clause and the two readings", "Difference in the vector"]
    rows = []
    for q, v in open_questions():
        effect = q.get("effect", "")
        if q.get("resolved_in"):
            r = q["resolved_in"]
            effect += f"\nResolved in v{r['version']} ({r['clause']})."
        rows.append([q["id"], v["id"], q["text"], effect])
    return dict(cap="Drafting questions for Gold Standard: clauses where two readings of MECD give different results", header=header, rows=rows,
                widths=[0.4, 0.55, 3.85, 1.85], size=8)


def t_procedure_steps():
    header = ["Step", "The final report, Section 4.2.2", "What the VVB records"]
    rows = [[f"{s['step']}. {s['name']}", s["report"] + ("\nGS consultation " + ", ".join(s["gs_consultation"]) if s.get("gs_consultation") else ""),
             "\n".join("• " + x for x in s["what_the_vvb_records"])]
            for s in PROCEDURE["steps"]]
    return dict(cap="The determination procedure", header=header, rows=rows, widths=[0.95, 2.2, 3.5], size=8)


def t_procedure_parameters():
    header = ["Value", "Proposal", "Reasoning"]
    rows = [[p["name"], "\n".join("• " + x for x in p["proposal"]), p["reasoning"]] for p in PROCEDURE["parameters"]]
    return dict(cap="Proposed values for what the final report leaves to programmes", header=header, rows=rows,
                widths=[1.0, 3.0, 2.65], size=8, note="Proposals for consultation, to be confirmed on metered data.")


def t_gs11817():
    header = ["Quantity"] + GS11817["columns"]
    rows = [[r["quantity"]] + r["values"] for r in GS11817["rows"]]
    return dict(cap="GS11817, second monitoring period, recomputed from the public record", header=header, rows=rows,
                widths=[1.5, 1.25, 1.25, 1.45, 1.1], size=8.5, note="Sources: " + GS11817["note"])


def t_layer1_boundary():
    header = ["What the system has to expose", "Cases"]
    rows = [[r["need"], ", ".join(r["cases"])] for r in BOUNDARY["requirements"]]
    n = sum(len(r["cases"]) for r in BOUNDARY["requirements"])
    return dict(cap=f"What a VVB needs to see to test the step from raw readings to device energy ({n} cases)",
                header=header, rows=rows, widths=[4.6, 1.7], size=8.5, note=BOUNDARY["note"].strip())


def t_evidence():
    header = ["Item", "Content", "Clause anchors"]
    rows, titles = [], {"handover_1": EVIDENCE["handover_1"]["title"], "handover_2": EVIDENCE["handover_2"]["title"],
                        "project_documents": "Project document"}
    for part, it in evidence_items():
        rows.append([f"{it['id']} {it['name']}", it["content"], "\n".join(it["anchors"])])
    return dict(cap="Digital evidence package with clause anchors", header=header, rows=rows,
                widths=[1.3, 3.2, 1.9], size=8,
                note="1.1 to 1.10: handover 1, dMRV platform to VVB. 2.1 to 2.6: handover 2, VVB to crediting programme. Items and wording from Prajapati et al. (2026), Section 4.2.5, Table 11. P1 is an existing project document. P2 to P5 are added by this package. GS consultation: Gold Standard's draft requirements for digital MRV solutions (22 October 2026), not adopted.")


def t_gs11817_checklist():
    header = ["#", "Requirement", "Status", "GS11817 in the public record"]
    rows = [[str(r["row"]), r["requirement"], r["status"], r["gs11817"]] for r in CHECKLIST]
    shade = [i for i, r in enumerate(CHECKLIST) if r["status"] == "Required"]
    return dict(cap="GS11817 against the checklist, from the public record", header=header, rows=rows, shade=shade,
                widths=[0.3, 2.3, 0.85, 3.2], size=8,
                note="Sources: Earthood (2026), ATEC (2026), the Hedera record and the Gold Standard registry. GS11817 applied MECD v1.1.")


def t_gs_consultation():
    header = ["Clause", "What the consultation version asks", "Where the package answers it"]
    rows = [[r["clause"], r["asks"], r["package"]] for r in GSMAP]
    return dict(cap="The package against Gold Standard's draft requirements for digital MRV solutions", header=header, rows=rows,
                widths=[0.85, 2.9, 2.9], size=8,
                note="Source: Gold Standard (2026f), draft for public consultation of 22 October 2026, not adopted. Clause numbers as in that version.")


def t_vectors_short():
    header = ["Vector", "What it tests", "Basis", "Cases"]
    rows = [[v["id"], v["title"], BASIS[v["basis"]], str(len(v["cases"]))] for v in VECTORS]
    return dict(cap="The 17 test vectors", header=header, rows=rows, widths=[0.55, 3.3, 1.15, 0.45], size=8,
                note="L1: raw meter readings to device energy. L2: device energy to emission reductions. Documented failure: the vector reproduces an error recorded in the GS11817 verification. Every vector applies to MECD v2.0 and v2.1.")


def t_checklist_binding():
    header = ["Row", "Requirement", "Status", "Basis"]
    rows = [[str(r["row"]), r["requirement"], r["status"], r["clause"].replace("MECD v2.0 ", "MECD ")]
            for r in CHECKLIST if r["status"] != "Proposed"]
    return dict(cap="The six checklist rows that bind under MECD or a programme condition", header=header, rows=rows,
                widths=[0.35, 3.6, 0.9, 1.5], size=8,
                note="The other 30 rows are the study's proposals. All 36 rows, with the evidence, test and proposed acceptance criterion for each, are in checklist/checklist.yaml and in the final report, Table 17.")


TABLES = {"vectors-short": t_vectors_short, "checklist-binding": t_checklist_binding, "levels": t_levels, "checklist": t_checklist, "vectors": t_vectors, "open-questions": t_open_questions,
          "procedure-steps": t_procedure_steps, "procedure-parameters": t_procedure_parameters, "gs11817": t_gs11817,
          "evidence": t_evidence, "gs11817-checklist": t_gs11817_checklist, "layer1-boundary": t_layer1_boundary, "gs-consultation": t_gs_consultation}
ANNEX_TABLES = {"evidence": "A1", "gs11817-checklist": "B1"}


CITED_TEXT = ""  # the document's text, set by parse(): the reference list holds only the sources it cites


def references():
    seen = []
    for key, s in SOURCES.items():
        if key.startswith("VERIFIER-INTERVIEW"):
            continue
        if CITED_TEXT and s.get("cite") and s["cite"] not in CITED_TEXT:
            continue
        ref = s["citation"]
        if s.get("url"):
            ref += " " + s["url"]
        seen.append(ref)
    return sorted(set(seen), key=lambda x: x.lower())


# ---------------------------------------------------------------- markdown source

def parse(md):
    global CITED_TEXT
    _, fm, body = md.split("---", 2)
    meta = yaml.safe_load(fm)
    if meta:
        CITED_TEXT = body
    blocks, buf, items = [], [], None

    def flush():
        nonlocal buf, items
        if buf:
            blocks.append(("p", " ".join(buf)))
            buf = []
        if items is not None:
            blocks.append(("ul", items))
            items = None

    for line in body.splitlines():
        s = line.rstrip()
        if s.startswith("|") and blocks and blocks[-1][0] == "dir" and blocks[-1][1] == "mdtable" and not buf and items is None:
            cells = [c.strip().replace("<br>", "\n") for c in s.strip().strip("|").split("|")]
            if not all(re.fullmatch(r":?-+:?", c) for c in cells):
                blocks[-1][3].append(cells)
            continue
        if s.startswith("::: mdtable "):
            flush()
            blocks.append(("dir", "mdtable", s[len("::: mdtable "):], []))
            continue
        if s.startswith("::: "):
            flush()
            parts = s[4:].split(" ", 1)
            blocks.append(("dir", parts[0], parts[1] if len(parts) > 1 else ""))
        elif s.startswith("## "):
            flush(); blocks.append(("h2", s[3:]))
        elif s.startswith("# "):
            flush(); blocks.append(("h1", s[2:]))
        elif s.startswith("- "):
            if buf:
                blocks.append(("p", " ".join(buf))); buf = []
            items = (items or []) + [s[2:]]
        elif not s:
            flush()
        else:
            if items is not None:
                items[-1] += " " + s.strip()
            else:
                buf.append(s.strip())
    flush()
    return meta, blocks


def md_spec(b):
    """A table written in the document as Markdown: '::: mdtable widths | caption | note', then pipe rows."""
    parts = [x.strip() for x in b[2].split(" | ")]
    unnumbered = parts[0].startswith("u:")  # 'u:' before the widths: a table without a number
    widths = [float(x) for x in parts[0].removeprefix("u:").split(",")]
    rows = b[3]
    return dict(cap=parts[1] if len(parts) > 1 else "", header=rows[0], rows=rows[1:], widths=widths, size=8,
                note=parts[2] if len(parts) > 2 else None, unnumbered=unnumbered)


def table_key(b):
    return "md:" + b[2] if b[1] == "mdtable" else b[2]


def table_spec(b):
    return md_spec(b) if b[1] == "mdtable" else TABLES[b[2]]()


def number_tables(blocks):
    n, nums = 0, {}
    for b in blocks:
        if b[0] == "dir" and b[1] in ("table", "mdtable"):
            if b[1] == "table" and b[2] in ANNEX_TABLES:
                nums[b[2]] = ANNEX_TABLES[b[2]]
            elif b[1] == "mdtable" and b[2].startswith("u:"):
                nums[table_key(b)] = ""
            else:
                n += 1
                nums[table_key(b)] = str(n)
    return nums


LINK = re.compile(r"\[([^\]]+)\]\(([^)\s]+)\)")


def plain_links(s):
    """Markdown links as plain text, for the Word file: the text, then the address in brackets."""
    return LINK.sub(lambda m: f"{m.group(1)} ({m.group(2)})" if m.group(2).startswith("http") else m.group(1), s)


# ---------------------------------------------------------------- Word document

def build_docx(meta, blocks, template, out):
    import docx
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Inches, Pt, RGBColor

    FONT, BODY, TEXT_W, TBL_W = "Inter", 10, 6.27, 9026
    if template:
        d = docx.Document(template)
        body = d.element.body
        for el in list(body.iterchildren()):
            if el.tag != qn("w:sectPr"):
                body.remove(el)
        for rId, rel in list(d.part.rels.items()):
            if rel.is_external or "comments" in rel.reltype:
                d.part.drop_rel(rId)
        for rId, rel in list(d.part.package.rels.items()):
            if rel.reltype.endswith("/custom-properties"):
                d.part.package.rels.pop(rId)
    else:
        d = docx.Document()
    d.core_properties.title = meta["title"]
    d.core_properties.author = "CarbonMarketsHQ"
    d.core_properties.last_modified_by = ""
    sec = d.sections[0]
    sec.page_width, sec.page_height = Inches(8.27), Inches(11.69)
    for side in ("left_margin", "right_margin", "top_margin", "bottom_margin"):
        setattr(sec, side, Inches(1))
    normal_name = "normal" if template and "normal" in [s.name for s in d.styles] else "Normal"
    normal = d.styles[normal_name]
    normal.font.size = Pt(BODY)
    normal.paragraph_format.line_spacing = 1.0
    fp = sec.footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    fld = OxmlElement("w:fldSimple"); fld.set(qn("w:instr"), "PAGE")
    fr = OxmlElement("w:r"); ft = OxmlElement("w:t"); ft.text = "1"; fr.append(ft); fld.append(fr); fp._p.append(fld)

    def font(run, size=None, bold=None, italic=None, color=None, mono=False):
        rpr = run._r.get_or_add_rPr()
        rf = rpr.find(qn("w:rFonts"))
        if rf is None:
            rf = OxmlElement("w:rFonts"); rpr.insert(0, rf)
        for a in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
            rf.set(qn(a), "Courier New" if mono else FONT)
        if size: run.font.size = Pt(size)
        if bold is not None: run.font.bold = bold
        if italic: run.font.italic = True
        if color: run.font.color.rgb = RGBColor.from_string(color)

    def runs(p, text, size=None, bold=False, italic=False, color=None):
        for part in re.split(r"(\*\*.+?\*\*)", text):
            if not part: continue
            if part.startswith("**"):
                font(p.add_run(part[2:-2]), size, True, italic, color)
            else:
                font(p.add_run(part), size, bold, italic, color)

    def para(text, after=140, size=None, italic=False, color=None, keep_next=False, align=None, bold=False):
        p = d.add_paragraph(style=normal_name)
        p.paragraph_format.space_after = Pt(after / 20)
        if keep_next: p.paragraph_format.keep_with_next = True
        if align: p.alignment = align
        runs(p, text, size, bold, italic, color)
        return p

    def heading(text, level):
        p = d.add_paragraph(style=f"Heading {level}")
        pf = p.paragraph_format; pf.keep_with_next = True
        if level == 1:
            pf.space_before = Pt(16); pf.space_after = Pt(6); size, bold, color = 14, False, "595959"
        elif level == 2:
            pf.space_before = Pt(10); pf.space_after = Pt(3); size, bold, color = BODY, True, "000000"
        else:
            pf.space_before = Pt(8); pf.space_after = Pt(2); size, bold, color = BODY, False, "000000"
        font(p.add_run(text), size, bold, color=color)

    def bullet(text, last):
        try:
            p = d.add_paragraph(style="List Bullet")
        except KeyError:
            p = d.add_paragraph(style=normal_name)
            p.paragraph_format.left_indent = Inches(0.4); p.paragraph_format.first_line_indent = Inches(-0.2)
            text = "• " + text
        p.paragraph_format.space_after = Pt(7 if last else 3)
        runs(p, text)

    def caption(text):
        para(text, italic=True, size=9, color="0E2841", keep_next=True, after=80)

    def cell(c, text, bold=False, size=9, shade=None):
        c.text = ""
        p = c.paragraphs[0]; p.paragraph_format.space_after = Pt(0)
        for k, line in enumerate(str(text).split("\n")):
            if k:
                p = c.add_paragraph(); p.paragraph_format.space_after = Pt(0)
            runs(p, line, size, bold)
        tcpr = c._tc.get_or_add_tcPr()
        mar = OxmlElement("w:tcMar")
        for side, w in (("top", "40"), ("left", "70"), ("bottom", "40"), ("right", "70")):
            m = OxmlElement(f"w:{side}"); m.set(qn("w:w"), w); m.set(qn("w:type"), "dxa"); mar.append(m)
        tcpr.append(mar)
        if shade:
            shd = OxmlElement("w:shd"); shd.set(qn("w:val"), "clear"); shd.set(qn("w:fill"), shade); tcpr.append(shd)

    def table(cap, header, rows, widths, size=9, note=None, shade=()):
        if cap: caption(cap)
        t = d.add_table(rows=1 + len(rows), cols=len(header))
        tblpr = t._tbl.tblPr
        borders = OxmlElement("w:tblBorders")
        for b in ("top", "left", "bottom", "right", "insideH", "insideV"):
            e = OxmlElement(f"w:{b}"); e.set(qn("w:val"), "single"); e.set(qn("w:sz"), "4"); e.set(qn("w:space"), "0"); e.set(qn("w:color"), "000000")
            borders.append(e)
        tblpr.append(borders)
        lay = OxmlElement("w:tblLayout"); lay.set(qn("w:type"), "fixed"); tblpr.append(lay)
        total = sum(widths)
        for i, gc in enumerate(t._tbl.tblGrid.findall(qn("w:gridCol"))):
            gc.set(qn("w:w"), str(int(TBL_W * widths[i] / total)))
        for i, w in enumerate(widths):
            for row in t.rows:
                row.cells[i].width = Inches(TEXT_W * w / total)
        for i, h in enumerate(header):
            cell(t.rows[0].cells[i], h, bold=True, size=size, shade="D9E2F3")
        for r, row in enumerate(rows):
            for i, v in enumerate(row):
                cell(t.rows[1 + r].cells[i], v, size=size, shade="EDEDED" if r in shade else None)
        for row in t.rows:
            row._tr.get_or_add_trPr().append(OxmlElement("w:cantSplit"))
        t.rows[0]._tr.get_or_add_trPr().append(OxmlElement("w:tblHeader"))
        para(note, size=8.5, after=160, color="555555") if note else para("", after=60)

    nums = number_tables(blocks)
    tp = d.add_paragraph(style="Title")
    font(tp.add_run(meta["title"]), 26, False, color="000000")
    para(meta["subtitle"], italic=True, size=12, color="404040", after=60)
    para(meta["audience"], size=9, color="555555", after=40)
    para(f"{meta['status']}. Package release {VERSION}.", size=9, color="555555", after=40)
    if meta.get("repository"):
        para(f"Repository: {meta['repository']}", size=9, color="555555", after=40)
    if meta.get("video"):
        para(f"Walkthrough video: {meta['video']}", size=9, color="555555")

    for i, b in enumerate(blocks):
        kind = b[0]
        if kind == "h1":
            heading(b[1], 1)
        elif kind == "h2":
            heading(b[1], 2)
        elif kind == "p":
            para(plain_links(b[1]))
        elif kind == "ul":
            for k, it in enumerate(b[1]):
                bullet(plain_links(it), k == len(b[1]) - 1)
        elif kind == "dir":
            name, arg = b[1], b[2]
            if name in ("table", "mdtable"):
                spec = table_spec(b)
                table((f"Table {nums[table_key(b)]} " if nums[table_key(b)] else "") + plain_links(spec['cap']), spec["header"], [[plain_links(c) for c in r] for r in spec["rows"]],
                      spec["widths"], spec["size"], plain_links(spec["note"]) if spec.get("note") else None, spec.get("shade", ()))
            elif name == "include":
                path = ROOT / arg
                if path.exists():
                    _, inc = parse("---\n{}\n---\n" + path.read_text())
                    for ib in inc:
                        if ib[0] == "p": para(ib[1])
                        elif ib[0] == "ul":
                            for k, it in enumerate(ib[1]): bullet(it, k == len(ib[1]) - 1)
                        elif ib[0] == "h2": heading(ib[1], 2)
                else:
                    para(f"[Pending: {arg}]")
            elif name == "box":
                title, _, text = arg.partition(" | ")
                para(title.strip(), after=60, bold=True, keep_next=True)
                para(plain_links(text.strip()))
            elif name == "references":
                for r in references():
                    p = para(r, after=50, size=8.5)
                    p.paragraph_format.left_indent = Inches(0.3); p.paragraph_format.first_line_indent = Inches(-0.3)
            elif name == "vectors-full":
                para("Each vector is also published as a YAML file and a JSON file in the package, with its full input data.", after=100)
                for v in VECTORS:
                    heading(f"{v['id']} {v['title']}", 2)
                    meta_rows = [["Tests", v["tests"]], ["Basis", BASIS[v["basis"]]],
                                 ["Clauses", "\n".join(f"{c['ref']}: \"{c['text']}\"" for c in v["clauses"])],
                                 ["Sources", "\n".join(f"{SOURCES[s['id']]['cite']}, {s['locator']}" for s in v["sources"])]]
                    if v.get("declarations"):
                        meta_rows.append(["Declarations", "\n".join(f"{x['name']}: {x['meaning']}" for x in v["declarations"])])
                    if v.get("parameters"):
                        meta_rows.append(["Shared inputs", lines({k: x for k, x in v["parameters"].items() if k not in ("note", "input_format")})])
                    meta_rows.append(["Fresh instances", "Vary: " + "; ".join(v["randomisation"]["vary"]) + ".\nInvariant: " + v["randomisation"]["invariant"]])
                    meta_rows.append(["Tolerance", f"{v['tolerance']['absolute']}. {v['tolerance'].get('note', '')}"])
                    table(None, ["Field", "Content"], meta_rows, [1.1, 5.2], size=7.5)
                    case_rows = []
                    for c in v["cases"]:
                        left = c["description"]
                        if c.get("declared"): left += "\nDeclared: " + fmt(c["declared"])
                        if c.get("input"): left += "\nInput: " + fmt(c["input"])
                        right = lines(c["expected"])
                        if c.get("detects"):
                            right += "\nWrong implementations: " + "; ".join(f"{x['error']} gives {fmt(x['output'])}" for x in c["detects"])
                        case_rows.append([c["id"], left, right, "\n".join(c["working"])])
                    table(None, ["Case", "Description, declarations and input", "Expected output", "Working"], case_rows,
                          [0.5, 2.0, 1.7, 2.1], size=7)
    d.save(out)


# ---------------------------------------------------------------- website

CSS = """
:root{--bg:#fbfbfa;--fg:#1d1f22;--muted:#5b6168;--line:#d9dde3;--head:#e8edf5;--link:#1f5fa8;--code:#f1f3f6;--accent:#0e2841}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#14161a;--fg:#e6e8eb;--muted:#a3a9b1;--line:#30353d;--head:#222a36;--link:#8ab8f0;--code:#1e2228;--accent:#c7d6ee}}
:root[data-theme="dark"]{--bg:#14161a;--fg:#e6e8eb;--muted:#a3a9b1;--line:#30353d;--head:#222a36;--link:#8ab8f0;--code:#1e2228;--accent:#c7d6ee}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 Inter,system-ui,-apple-system,"Segoe UI",sans-serif}
header.site,footer.site{border-bottom:1px solid var(--line);padding:12px 16px}
footer.site{border-top:1px solid var(--line);border-bottom:0;color:var(--muted);font-size:14px;margin-top:48px}
header.site nav{display:flex;flex-wrap:wrap;gap:6px 18px;max-width:1100px;margin:0 auto;align-items:baseline}
header.site .brand{font-weight:600;color:var(--fg);margin-right:auto}
main{max-width:1100px;margin:0 auto;padding:8px 16px}
a{color:var(--link)}
h1{font-size:28px;line-height:1.25;margin:24px 0 8px}
h2{font-size:21px;margin:32px 0 8px;color:var(--accent)}
h3{font-size:17px;margin:24px 0 6px}
p,li{max-width:72ch}
.sub{color:var(--muted);margin-top:0}
.cap{font-style:italic;color:var(--accent);font-size:14px;margin:18px 0 6px}
.note{color:var(--muted);font-size:13px;margin:6px 0 18px}
.scroll{overflow-x:auto;border:1px solid var(--line);border-radius:6px}
table{border-collapse:collapse;width:100%;font-size:13.5px}
th,td{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}
th{background:var(--head);position:sticky;top:0}
td{white-space:pre-line}
tr.req td{background:var(--head)}
code,pre{background:var(--code);border-radius:4px;font:13px/1.45 ui-monospace,Menlo,Consolas,monospace}
pre{padding:10px 12px;overflow-x:auto}
blockquote{margin:8px 0;padding:4px 12px;border-left:3px solid var(--line);color:var(--muted)}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;margin:16px 0}
.card{border:1px solid var(--line);border-radius:8px;padding:12px 14px}
.card h3{margin-top:0}
.tag{display:inline-block;font-size:12px;border:1px solid var(--line);border-radius:10px;padding:0 8px;color:var(--muted)}
input[type=search]{width:100%;max-width:420px;padding:8px 10px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--fg);font:inherit;margin:8px 0}
"""


def h(s):
    return html.escape(str(s))


def inline(s):
    out = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", h(s))
    return LINK.sub(lambda m: f'<a href="{m.group(2)}">{m.group(1)}</a>', out)


def page(title, body, depth=0):
    up = "../" * depth
    nav = (f'<a class="brand" href="{up}index.html">eCooking dMRV study</a>'
           f'<a href="{up}method.html">VVB method</a><a href="{up}vectors/index.html">Test vectors</a>'
           f'<a href="{up}method.html#sec-3">Checklist</a><a href="{up}data/index.html">Data</a>')
    return (f"<!doctype html><html lang=\"en-GB\"><head><meta charset=\"utf-8\">"
            f"<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>{h(title)}</title>"
            f"<link rel=\"stylesheet\" href=\"{up}style.css\"></head><body>"
            f"<header class=\"site\"><nav>{nav}</nav></header><main>{body}</main>"
            f"<footer class=\"site\"><main>Package release {h(VERSION)}. Text and data CC BY 4.0, code MIT. Maintained by CarbonMarketsHQ. "
            f"Built from the package's source files.</main></footer></body></html>")


def html_table(spec, label=None, idattr=""):
    cap = f"<p class=\"cap\">{h(label + ' ' if label else '')}{h(spec['cap'])}</p>" if spec.get("cap") else ""
    head = "".join(f"<th>{h(x)}</th>" for x in spec["header"])
    sh = set(spec.get("shade", ()))
    body = "".join(("<tr class=\"req\">" if k in sh else "<tr>") + "".join(f"<td>{h(c)}</td>" for c in row) + "</tr>"
                   for k, row in enumerate(spec["rows"]))
    note = f"<p class=\"note\">{h(spec['note'])}</p>" if spec.get("note") else ""
    return f"{cap}<div class=\"scroll\"><table{idattr}><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>{note}"


def vector_link_cells(text, depth):
    return re.sub(r"\b(L[12]-0[0-9])\b", lambda m: f'<a href="{"../" * depth}vectors/{m.group(1)}.html">{m.group(1)}</a>', text)


def build_site(meta, blocks, out):
    if out.exists():
        shutil.rmtree(out)
    (out / "vectors").mkdir(parents=True)
    (out / "data" / "vectors").mkdir(parents=True)
    (out / "style.css").write_text(CSS)
    nums = number_tables(blocks)

    # Method page: the whole document.
    parts, sec = [f"<h1>{h(meta['title'])}</h1><p class=\"sub\">{h(meta['subtitle'])}</p>"
                  f"<p class=\"note\">{h(meta['audience'])}. {h(meta['status'])}.</p>"
                  + (f"<p class=\"note\"><a href=\"{h(meta['repository'])}\">Repository</a> · <a href=\"{h(meta['video'])}\">Walkthrough video</a></p>" if meta.get("repository") and meta.get("video") else "")], 0
    for b in blocks:
        if b[0] == "h1":
            m = re.match(r"^(\d+)\.", b[1]); anchor = f"sec-{m.group(1)}" if m else re.sub(r"\W+", "-", b[1].lower()).strip("-")
            parts.append(f"<h2 id=\"{anchor}\">{h(b[1])}</h2>")
        elif b[0] == "h2":
            parts.append(f"<h3>{h(b[1])}</h3>")
        elif b[0] == "p":
            parts.append(f"<p>{inline(b[1])}</p>")
        elif b[0] == "ul":
            parts.append("<ul>" + "".join(f"<li>{inline(x)}</li>" for x in b[1]) + "</ul>")
        elif b[0] == "dir":
            name, arg = b[1], b[2]
            if name in ("table", "mdtable"):
                parts.append(vector_link_cells(html_table(table_spec(b), f"Table {nums[table_key(b)]}" if nums[table_key(b)] else None), 0))
            elif name == "include":
                path = ROOT / arg
                if path.exists():
                    _, inc = parse("---\n{}\n---\n" + path.read_text())
                    for ib in inc:
                        if ib[0] == "p": parts.append(f"<p>{inline(ib[1])}</p>")
                        elif ib[0] == "ul": parts.append("<ul>" + "".join(f"<li>{inline(x)}</li>" for x in ib[1]) + "</ul>")
                        elif ib[0] == "h2": parts.append(f"<h3>{h(ib[1])}</h3>")
                else:
                    parts.append(f"<p>[Pending: {h(arg)}]</p>")
            elif name == "box":
                title, _, text = arg.partition(" | ")
                parts.append(f"<aside class=\"box\"><p><strong>{h(title.strip())}</strong></p><p>{inline(text.strip())}</p></aside>")
            elif name == "references":
                parts.append("<ul>" + "".join(f"<li>{h(r)}</li>" for r in references()) + "</ul>")
            elif name == "vectors-full":
                parts.append("<p>Each vector has its own page, with its full input data and downloads: "
                             "<a href=\"vectors/index.html\">test vectors</a>.</p>")
    (out / "method.html").write_text(page(meta["title"], "".join(parts)))

    # Vector index and one page per vector.
    spec = t_vectors()
    idx = ("<h1>Test vectors</h1><p class=\"sub\">MECD v2.0 and v2.1, release " + h(VERSION) + "</p>"
           "<p>Each vector tests one rule of the calculation, with expected outputs worked by hand from the methodology. "
           "Download a vector as YAML or JSON from its page, or all of them from the <a href=\"../data/index.html\">data page</a>.</p>"
           "<input type=\"search\" id=\"q\" placeholder=\"Filter by clause, word or ID\" aria-label=\"Filter vectors\">"
           + vector_link_cells(html_table(spec, None, ' id="vt"'), 1) +
           "<script>document.getElementById('q').addEventListener('input',e=>{const q=e.target.value.toLowerCase();"
           "document.querySelectorAll('#vt tbody tr').forEach(r=>{r.style.display=r.textContent.toLowerCase().includes(q)?'':'none'})})</script>")
    (out / "vectors" / "index.html").write_text(page("Test vectors", idx, 1))
    for v in VECTORS:
        b = [f"<p><a href=\"index.html\">All vectors</a></p><h1>{h(v['id'])} {h(v['title'])}</h1>",
             f"<p class=\"sub\"><span class=\"tag\">Layer {v['layer']}</span> <span class=\"tag\">{h(BASIS[v['basis']])}</span> "
             f"<span class=\"tag\">version {h(v['version'])}</span> "
             f"<span class=\"tag\">{h(v['methodology']['name'])} {h(', '.join('v' + x for x in v['methodology']['versions']))}</span></p>",
             f"<p>{h(v['tests'])}</p>",
             f"<p><a href=\"../data/vectors/{h(VFILES[v['id']])}\">YAML</a> · <a href=\"../data/vectors/{h(v['id'])}.json\">JSON</a></p>",
             "<h2>Clauses</h2>"]
        b += [f"<p><strong>{h(c['ref'])}</strong></p><blockquote>{h(c['text'])}</blockquote>" for c in v["clauses"]]
        b.append("<h2>Sources</h2><ul>" + "".join(
            f"<li>{h(SOURCES[s['id']]['cite'])}, {h(s['locator'])}" + (f". {h(s['note'])}" if s.get("note") else "") + "</li>"
            for s in v["sources"]) + "</ul>")
        if v.get("declarations"):
            b.append("<h2>Declarations</h2><ul>" + "".join(
                f"<li><strong>{h(x['name'])}</strong>: {h(x['meaning'])}" + (" Options: " + h("; ".join(x["options"])) if x.get("options") else "")
                + "".join(f" Settled in v{h(k)}: {h(val)}." for k, val in (x.get("settled") or {}).items()) + "</li>"
                for x in v["declarations"]) + "</ul>")
        if v.get("parameters"):
            b.append("<h2>Shared inputs</h2><pre>" + h(yaml.safe_dump(v["parameters"], sort_keys=False, allow_unicode=True)) + "</pre>")
        b.append("<h2>Cases</h2>")
        for c in v["cases"]:
            b.append(f"<h3 id=\"{h(c['id'])}\">{h(c['id'])}: {h(c['description'])}</h3>")
            b.append(f"<p class=\"sub\"><span class=\"tag\">{h(c['status'])}</span>"
                     + (f" <span class=\"tag\">applies to {h(', '.join('v' + x for x in c['applies_to']))}</span>" if c.get("applies_to") else "") + "</p>")
            if c.get("declared"):
                b.append("<p><strong>Declared</strong></p><pre>" + h(yaml.safe_dump(c["declared"], sort_keys=False, allow_unicode=True)) + "</pre>")
            if c.get("input"):
                b.append("<p><strong>Input</strong></p><pre>" + h(yaml.safe_dump(c["input"], sort_keys=False, allow_unicode=True)) + "</pre>")
            b.append("<p><strong>Expected output</strong></p><pre>" + h(yaml.safe_dump(c["expected"], sort_keys=False, allow_unicode=True)) + "</pre>")
            b.append("<p><strong>Working</strong></p><ol>" + "".join(f"<li>{h(x)}</li>" for x in c["working"]) + "</ol>")
            if c.get("detects"):
                b.append("<p><strong>Outputs of known wrong implementations</strong></p><ul>" + "".join(
                    f"<li>{h(x['error'])}: {h(fmt(x['output']))}</li>" for x in c["detects"]) + "</ul>")
        b.append(f"<h2>Tolerance</h2><p>{h(v['tolerance']['absolute'])}. {h(v['tolerance'].get('note', ''))}</p>")
        if v.get("open_questions"):
            b.append("<h2>Open questions</h2>" + "".join(
                f"<p><strong>{h(q['id'])}:</strong> {h(q['text'])}</p>" + (f"<p class=\"note\">{h(q['effect'])}</p>" if q.get("effect") else "")
                + (f"<p class=\"note\">Resolved in v{h(q['resolved_in']['version'])} ({h(q['resolved_in']['clause'])}): {h(q['resolved_in']['text'])}</p>" if q.get("resolved_in") else "")
                for q in v["open_questions"]))
        b.append("<h2>Fresh instances</h2><ul>" + "".join(f"<li>{h(x)}</li>" for x in v["randomisation"]["vary"]) +
                 f"</ul><p>Must remain true: {h(v['randomisation']['invariant'])}</p>")
        b.append("<p>Checklist rows: " + ", ".join(f"<a href=\"../method.html#sec-3\">{r}</a>" for r in v["checklist_rows"]) + "</p>")
        (out / "vectors" / f"{v['id']}.html").write_text(page(f"{v['id']} {v['title']}", "".join(b), 1))

    # Data downloads.
    data = out / "data"
    for p in sorted((ROOT / "vectors").glob("*.yaml")):
        shutil.copy(p, data / "vectors" / p.name)
        vv = yaml.safe_load(p.read_text())
        (data / "vectors" / f"{vv['id']}.json").write_text(json.dumps(vv, indent=2, ensure_ascii=False))
    for rel in ["checklist/checklist.yaml", "checklist/evidence-package.yaml", "checklist/levels.yaml",
                "procedure/procedure.yaml", "sources/sources.yaml"]:
        src = ROOT / rel
        shutil.copy(src, data / src.name)
        (data / (src.stem + ".json")).write_text(json.dumps(yaml.safe_load(src.read_text()), indent=2, ensure_ascii=False))
    shutil.copy(ROOT / "schema" / "vector.schema.json", data / "vector.schema.json")
    files = sorted(x.relative_to(data).as_posix() for x in data.rglob("*") if x.is_file())
    (data / "index.html").write_text(page("Data", "<h1>Data</h1><p>The source files of release " + h(VERSION) +
                                          ", as YAML and JSON. The schema validates every vector.</p><ul>" +
                                          "".join(f"<li><a href=\"{h(f)}\">{h(f)}</a></li>" for f in files) + "</ul>", 1))

    # Home: the index of the study's outputs by audience.
    outs = AUDIENCES["outputs"]
    cards = []
    for a in AUDIENCES["audiences"]:
        li = []
        for it in a["items"]:
            o = outs[it["output"]]
            name = o["title"]
            link = f"<a href=\"{h(o['link'])}\">{h(name)}</a>" if o.get("link") else f"{h(name)} <span class=\"tag\">publication pending</span>"
            li.append(f"<li>{link}: {h(it['use'][0].lower() + it['use'][1:])}</li>")
        cards.append(f"<div class=\"card\"><h3>{h(a['name'])}</h3><p>{h(a['intro'])}</p><ul>{''.join(li)}</ul></div>")
    home = ("<h1>The digital value chain of an eCooking carbon credit</h1>"
            "<p class=\"sub\">What each reader can use, from the study and this package.</p>"
            f"<div class=\"cards\">{''.join(cards)}</div>"
            "<h2>For VVBs: validating the calculation</h2>"
            "<p>MECD requires the verifier to validate the software that turns meter readings into credits, without saying how. "
            "The <a href=\"method.html\">VVB method</a> sets out a graded checklist, a determination procedure and "
            f"<a href=\"vectors/index.html\">{len(VECTORS)} test vectors</a> with expected outputs worked by hand from the methodology.</p>")
    (out / "index.html").write_text(page("eCooking dMRV study", home))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--template", help="a .docx whose styles and page set-up the document should use")
    args = ap.parse_args()
    meta, blocks = parse((ROOT / "doc" / "package.md").read_text())
    DIST.mkdir(exist_ok=True)
    build_docx(meta, blocks, args.template, DIST / "ecooking-algorithm-validation.docx")
    build_site(meta, blocks, DIST / "site")
    print(f"Built release {VERSION}: {DIST / 'ecooking-algorithm-validation.docx'} and {DIST / 'site'}")


if __name__ == "__main__":
    main()

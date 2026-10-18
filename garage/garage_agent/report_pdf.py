"""Mechanic work order as PDF (fpdf2): urgency, vehicle, perception, ranked hypotheses, fault-code
families, checks to do first, parts and labour, sources, annotated photo; the engine recording is
attached inside the PDF (attachments panel)."""
from __future__ import annotations

import os
import re
from pathlib import Path

from fpdf import FPDF
from fpdf.enums import XPos, YPos

from .texts import colour_name

L = {
    "fr": {"title": "Ordre de travail — pré-diagnostic", "vehicle": "Véhicule", "reported": "Signalé par le client",
           "message": "Message", "codes": "Codes défaut fournis", "none": "aucun", "perception": "Perception",
           "lights": "Témoins détectés (photo)", "audio": "Son moteur", "hyp": "Hypothèses classées",
           "cause": "Cause", "conf": "Confiance", "support": "Support", "evidence": "Preuves",
           "dtc": "Codes défaut et familles", "checks": "Contrôles à faire en premier", "parts": "Pièces et main-d'œuvre",
           "labour": "Main-d'œuvre estimée", "cost": "Coût estimé", "sources": "Sources (manuels constructeur)",
           "photo": "Photo du tableau de bord (annotée)", "attach": "Enregistrement moteur joint au PDF",
           "critic": "Contrôle qualité (agent critique)", "uncertainty": "Incertitude", "page": "p.",
           "mileage": "Kilométrage", "context": "Situation", "status": "Statut", "unavailable": "modèle audio non installé",
           "section": "Section du manuel", "page_h": "Page", "filter": "Filtre véhicule (✓ = cité)",
           "title_h": "Intitulé", "decision": "modèle de décision",
           "conf_v": {"high": "élevée", "medium": "moyenne", "low": "faible"}},
    "en": {"title": "Work order — pre-diagnosis", "vehicle": "Vehicle", "reported": "Reported by the client",
           "message": "Message", "codes": "Fault codes given", "none": "none", "perception": "Perception",
           "lights": "Lights detected (photo)", "audio": "Engine sound", "hyp": "Ranked hypotheses",
           "cause": "Cause", "conf": "Confidence", "support": "Support", "evidence": "Evidence",
           "dtc": "Fault codes and families", "checks": "Checks to do first", "parts": "Parts and labour",
           "labour": "Estimated labour", "cost": "Estimated cost", "sources": "Sources (manufacturer manuals)",
           "photo": "Dashboard photo (annotated)", "attach": "Engine recording attached to this PDF",
           "critic": "Quality check (critic agent)", "uncertainty": "Uncertainty", "page": "p.",
           "mileage": "Mileage", "context": "Situation", "status": "Status", "unavailable": "audio model not installed",
           "section": "Manual section", "page_h": "Page", "filter": "Vehicle filter (✓ = cited)",
           "title_h": "Title", "decision": "decision model",
           "conf_v": {"high": "high", "medium": "medium", "low": "low"}},
}
URG_RGB = {"stop": (200, 30, 30), "soon": (215, 120, 0), "monitor": (30, 130, 70)}


def _font_dir():
    try:
        import matplotlib
        d = Path(matplotlib.get_data_path()) / "fonts" / "ttf"
        return d if (d / "DejaVuSans.ttf").exists() else None
    except Exception:
        return None


class WorkOrderPDF(FPDF):
    def __init__(self, lang):
        super().__init__(format="A4")
        self._lbl = L.get(lang, L["fr"])
        fd = _font_dir()
        if fd:
            self.add_font("dv", "", str(fd / "DejaVuSans.ttf"))
            self.add_font("dv", "B", str(fd / "DejaVuSans-Bold.ttf"))
            self._fam, self._uni = "dv", True
        else:
            self._fam, self._uni = "helvetica", False
        self.set_auto_page_break(True, 15)
        self.set_margins(14, 14, 14)

    def clean(self, s):
        s = "" if s is None else str(s)
        s = re.sub(r"[\U00010000-\U0010FFFF]", "", s)          # emoji etc.
        return s if self._uni else s.encode("latin-1", "replace").decode("latin-1")

    def footer(self):
        self.set_y(-12)
        self.set_font(self._fam, "", 7)
        self.set_text_color(120)
        self.cell(0, 5, self.clean(f"Garage Augmenté · {self.page_no()}"), align="C")
        self.set_text_color(0)

    def heading(self, text):
        self.ln(2)
        self.set_font(self._fam, "B", 11)
        self.set_fill_color(235, 238, 243)
        self.cell(0, 7, self.clean(text), fill=True, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        self.set_font(self._fam, "", 9)
        self.ln(1)

    def para(self, text, size=9, bold=False):
        self.set_font(self._fam, "B" if bold else "", size)
        self.multi_cell(0, 4.6, self.clean(text), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        self.set_font(self._fam, "", 9)

    def kv(self, k, v):
        self.set_font(self._fam, "B", 9)
        self.cell(42, 5, self.clean(k))
        self.set_font(self._fam, "", 9)
        self.multi_cell(0, 5, self.clean(v), new_x=XPos.LMARGIN, new_y=YPos.NEXT)

    def tbl(self, header, rows, widths):
        self.set_font(self._fam, "", 8)
        with super().table(col_widths=widths, text_align="LEFT", line_height=4.4,
                           first_row_as_headings=True) as t:
            r = t.row()
            for c in header:
                r.cell(self.clean(c))
            for row in rows:
                r = t.row()
                for c in row:
                    r.cell(self.clean(c))
        self.set_font(self._fam, "", 9)


def _rng(r, unit=""):
    return f"{r[0]}–{r[1]}{unit}" if r else "—"


def render_work_order(wo, out_path, photo=None, audio=None):
    pdf = WorkOrderPDF(wo.get("language", "fr"))
    lb = pdf._lbl
    pdf.add_page()
    pdf.set_font(pdf._fam, "B", 15)
    pdf.cell(0, 8, pdf.clean(lb["title"]), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_font(pdf._fam, "", 8)
    pdf.set_text_color(110)
    pdf.cell(0, 5, pdf.clean(f'#{wo["id"]} · {wo["created_at"]}'), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_text_color(0)

    u = wo["urgency"]
    pdf.ln(1)
    pdf.set_fill_color(*URG_RGB.get(u["level"], (90, 90, 90)))
    pdf.set_text_color(255)
    pdf.set_font(pdf._fam, "B", 12)
    pdf.cell(0, 9, pdf.clean("  " + u["label"]), fill=True, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_text_color(0)
    for r in u.get("reasons", []):
        pdf.para("• " + r, 8)

    v = wo["vehicle"]
    pdf.heading(lb["vehicle"])
    pdf.kv(lb["vehicle"], " ".join(str(x) for x in (v.get("make"), v.get("model"), v.get("year")) if x) or "—")
    if v.get("mileage"):
        pdf.kv(lb["mileage"], f'{v["mileage"]:,} km'.replace(",", " "))

    rep = wo["reported"]
    pdf.heading(lb["reported"])
    pdf.kv(lb["message"], rep.get("message") or "—")
    pdf.kv(lb["codes"], ", ".join(rep.get("dtc_codes") or []) or lb["none"])

    pdf.heading(lb["perception"])
    lights = wo["perception"]["lights"]
    if lights:
        pdf.tbl(["#", lb["lights"], "", lb["conf"]],
                  [[x["ref"], x["name"], f'{colour_name(x["colour"], wo.get("language", "fr"))} ({x["colour_source"]})',
                    f'{x["confidence"]:.2f}'] for x in lights],
                  (10, 90, 45, 25))
    a = wo["perception"]["audio"]
    if a.get("status") and a["status"] != "not_provided":
        if a.get("label"):
            top = ", ".join(f'{x["label"]} {x["p"]:.2f}' for x in a.get("top") or [])
            pdf.kv(lb["audio"], f'{a["label"]} ({a["p"]:.2f}, {a["status"]}) — {a.get("meaning") or ""}')
            pdf.kv("", f'top-3: {top}; {lb["context"]}: {a.get("context")}' + (f'; flags: {", ".join(a["flags"])}' if a.get("flags") else ""))
        else:
            pdf.kv(lb["audio"], f'{lb["status"]}: {a["status"]}' + (f' ({lb["unavailable"]})' if a["status"] == "unavailable" else ""))

    pdf.heading(lb["hyp"])
    rows = []
    for hy in wo["hypotheses"]:
        sup = f'{hy["support"]:.2f}' if isinstance(hy.get("support"), (int, float)) else "—"
        cause = hy["cause"] + (f'\n{hy["reasoning"]}' if hy.get("reasoning") else "")
        rows.append([str(hy["rank"]), cause, lb["conf_v"].get(hy["confidence"], hy["confidence"]), sup,
                     ", ".join(hy["evidence"])])
    if rows:
        pdf.tbl(["#", lb["cause"], lb["conf"], lb["support"], lb["evidence"]], rows, (8, 107, 22, 18, 27))
    else:
        pdf.para("—")

    if wo["dtc"]:
        pdf.heading(lb["dtc"])
        rows = []
        for d in wo["dtc"]:
            fam = d.get("family") or {}
            fam_s = " / ".join(x for x in (fam.get("system_fr" if wo["language"] == "fr" else "system"),
                                           fam.get("subsystem_fr" if wo["language"] == "fr" else "subsystem"),
                                           fam.get("scope"), fam.get("group")) if x)
            rep_ = d.get("repair") or {}
            rows.append([d["code"], d.get("title") or "—", fam_s, _rng(rep_.get("estimated_hours"), " h")])
        pdf.tbl(["Code", lb["title_h"], "SAE J2012", lb["labour"]], rows, (18, 70, 70, 24))

    pdf.heading(lb["checks"])
    for i, c in enumerate(wo["checks_first"], 1):
        pdf.para(f"{i}. {c}")

    pl = wo["parts_and_labour"]
    pdf.heading(lb["parts"])
    pdf.para(", ".join(pl["parts"]) if pl["parts"] else "—")
    if pl.get("labour_hours"):
        pdf.kv(lb["labour"], _rng(pl["labour_hours"], " h"))
        pdf.kv(lb["cost"], _rng(pl["cost_eur"], " EUR") + (f' ({pl["basis"]})' if pl.get("basis") else ""))

    if wo["sources"]:
        pdf.heading(lb["sources"])
        rows = [[s["ref"], s["title"] or "—", f'{lb["page"]} {s["page"]}' if s.get("page") else "—",
                 (s.get("filter_level") or "") + (" ✓" if s.get("cited") else "")] for s in wo["sources"]]
        pdf.tbl(["#", lb["section"], lb["page_h"], lb["filter"]], rows, (10, 120, 16, 36))
        urls = sorted({s["url"] for s in wo["sources"] if s.get("cited") and s.get("url")})
        for url in urls[:6]:
            pdf.set_font(pdf._fam, "", 7)
            pdf.multi_cell(0, 3.8, pdf.clean(url), link=url, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        pdf.set_font(pdf._fam, "", 9)

    c = wo["critic"]
    pdf.heading(lb["critic"])
    pdf.kv(lb["status"], f'{c["status"]} ({lb["decision"]}: {c.get("decision_backend")})')
    if c["flags"]:
        pdf.kv("flags", ", ".join(c["flags"]))
    for e in c["edits"][:8]:
        pdf.para("• " + e, 8)

    if photo and os.path.exists(photo):
        pdf.heading(lb["photo"])
        try:
            pdf.image(str(photo), w=min(150, pdf.epw))
        except Exception:
            pdf.para(Path(photo).name)
    if audio and os.path.exists(audio):
        pdf.heading(lb["attach"])
        pdf.embed_file(str(audio), desc="Engine recording")
        pdf.para(Path(audio).name)

    pdf.heading(lb["uncertainty"])
    pdf.para(wo["uncertainty"])
    pdf.ln(2)
    pdf.set_fill_color(255, 244, 214)
    pdf.set_font(pdf._fam, "B", 10)
    pdf.multi_cell(0, 6, pdf.clean(wo["disclaimer"]), fill=True, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.output(str(out_path))
    return str(out_path)


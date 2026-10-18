"""Small structured knowledge the agents use directly (no network): vehicle catalog, warning-light
rules, OBDex fault codes, vision / audio class maps, DTC families, language detection.

The same rules and OBDex data are served by the retrieval API; the local copies keep the safety rules
working when that API is down."""
from __future__ import annotations

import csv
import gzip
import json
import re
import unicodedata
from functools import lru_cache

from .config import PKG_DATA


def fold(s) -> str:
    return unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().lower()


def key(s) -> str:
    """Same normalisation as the corpus: 'Classe C' -> 'classe-c', 'Citroën' -> 'citroen'."""
    return re.sub(r"[^a-z0-9.+]+", "-", fold(s)).strip("-")


def _json(name):
    return json.loads((PKG_DATA / name).read_text(encoding="utf-8"))


# ------------------------------------------------------------------ vehicle catalog
MAKE_ALIASES = {"vw": "volkswagen", "mercedes": "mercedes-benz", "benz": "mercedes-benz", "merc": "mercedes-benz",
                "vauxhall": "opel", "cupra": "seat", "jaecoo": "omoda", "citroen": "citroen", "hundai": "hyundai",
                "hyundia": "hyundai", "peugot": "peugeot", "renaut": "renault", "toyta": "toyota"}


@lru_cache(maxsize=1)
def catalog():
    """{make_key: {"make": display, "families": {family: {...}}, "aliases": {alias_key: family}}}"""
    cat = {}
    with open(PKG_DATA / "vehicle_catalog.csv", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            m = cat.setdefault(row["make_key"], {"make": row["make"], "families": {}, "aliases": {}})
            fam = row["model_family"]
            m["families"][fam] = {"names": row["model_names"], "year_min": int(row["year_min"] or 0),
                                  "year_max": int(row["year_max"] or 0), "documents": int(row["documents"] or 0),
                                  "official_documents": int(row["official_documents"] or 0),
                                  "languages": row["languages"]}
            for k in row["model_keys"].split("|"):
                m["aliases"].setdefault(k, fam)
            m["aliases"].setdefault(fam, fam)
    return cat


def resolve_make(make):
    if not make:
        return None
    mk = MAKE_ALIASES.get(key(make), key(make))
    if mk in catalog():
        return mk
    for k in catalog():          # "mercedes benz" -> "mercedes-benz", "alfa" -> "alfa-romeo"
        if k.replace("-", "") == mk.replace("-", "") or k.startswith(mk + "-"):
            return k
    return mk


def resolve_model(make_key, model):
    """Free text ('208 GT Line', 'Clio 4') -> catalog family key, or the normalised text if unknown."""
    if not model:
        return None
    mkey = key(model)
    fams = catalog().get(make_key, {}).get("aliases", {})
    if mkey in fams:
        return fams[mkey]
    compact = {k.replace("-", ""): v for k, v in fams.items()}
    if mkey.replace("-", "") in compact:
        return compact[mkey.replace("-", "")]
    for k in sorted(fams, key=len, reverse=True):
        if mkey.startswith(k + "-"):
            return fams[k]
    return mkey


def vehicle_profile(make=None, model=None, year=None, mileage=None, fuel=None):
    mk = resolve_make(make)
    fam = resolve_model(mk, model) if mk else None
    entry = catalog().get(mk or "", {})
    fam_info = entry.get("families", {}).get(fam or "")
    year_ok = None
    if fam_info and year:
        year_ok = fam_info["year_min"] - 1 <= int(year) <= fam_info["year_max"] + 1
    return {"make": entry.get("make") or (make.strip().title() if make else None),
            "model": (fam_info["names"].split("|")[0].strip() if fam_info else (model.strip() if model else None)),
            "model_input": model, "year": year, "mileage": mileage, "fuel": fuel,
            "make_key": mk, "model_key": fam,
            "make_in_catalog": bool(entry), "model_in_catalog": bool(fam_info),
            "manual_years": [fam_info["year_min"], fam_info["year_max"]] if fam_info else None,
            "year_covered": year_ok,
            "manual_documents": fam_info["documents"] if fam_info else 0}


_YEAR = re.compile(r"\b(19[89]\d|20[0-4]\d)\b")
_KM = re.compile(r"\b(\d{1,3}(?:[ .]\d{3})+|\d{4,7})\s?(?:km|kms|kilom)", re.I)


def guess_vehicle_from_text(text):
    """Deterministic vehicle extraction (no LLM): a make named in the text, a model name of the catalog
    (a model unique to one make implies the make: "208" -> Peugeot), a 4-digit year, a mileage in km."""
    f = fold(text or "")
    tokens = re.findall(r"[a-z0-9][a-z0-9+.-]*", f)
    grams = tokens + [f"{a}-{b}" for a, b in zip(tokens, tokens[1:])]
    out = {}
    for g in grams:
        mk = MAKE_ALIASES.get(g, g)
        if mk in catalog() and len(mk) > 2:
            out["make"] = catalog()[mk]["make"]
            break
    mk = resolve_make(out.get("make")) if out.get("make") else None
    hits = {}
    for g in sorted(set(grams), key=len, reverse=True):
        if len(g) < 2 or (g.isdigit() and len(g) > 4):
            continue
        if not mk and ((g.isdigit() and len(g) == 4) or (len(g) <= 3 and g.isalpha())):
            continue        # "2008" may be a year, "up"/"ka" may be words: only with the make named
        for make_key, entry in catalog().items():
            if mk and make_key != mk:
                continue
            fam = entry["aliases"].get(g)
            if fam:
                hits.setdefault(g, set()).add((make_key, fam))
    model_token = None
    for g, found in sorted(hits.items(), key=lambda kv: -len(kv[0])):
        if len(found) == 1:                         # unambiguous model
            make_key, fam = next(iter(found))
            out.setdefault("make", catalog()[make_key]["make"])
            out["model"] = catalog()[make_key]["families"][fam]["names"].split("|")[0].strip()
            model_token = g
            break
    years = [y for y in _YEAR.findall(f) if y != model_token]
    if years:
        out["year"] = int(years[0])
    km = _KM.search(f)
    if km:
        out["mileage"] = int(re.sub(r"\D", "", km.group(1)))
    return out


def makes():
    return sorted(({"key": k, "name": v["make"]} for k, v in catalog().items()), key=lambda m: m["name"])


def models_of(make):
    mk = resolve_make(make)
    fams = catalog().get(mk or "", {}).get("families", {})
    return [{"key": k, "name": v["names"].split("|")[0].strip(), "years": [v["year_min"], v["year_max"]]}
            for k, v in sorted(fams.items())]


# ------------------------------------------------------------------ warning-light rules
@lru_cache(maxsize=1)
def light_rules():
    rules = _json("warning_light_rules.json")
    extra = _json("vision_classes.json").get("extra_lights", [])
    known = {l["id"] for l in rules["lights"]}
    rules["lights"] = rules["lights"] + [l for l in extra if l["id"] not in known]
    return rules


def light_by_id(light_id):
    return next((l for l in light_rules()["lights"] if l["id"] == light_id), None)


def colour_rule(colour):
    if not colour:
        return None
    rules = light_rules()["colours"]
    r = rules.get(fold(colour))
    if r and "same_as" in r:
        r = dict(rules[r["same_as"]], colour=fold(colour))
    return r


def lookup_light(name=None, colour=None):
    """Same contract as the retrieval API's GET /light: {"light": rule?, "colour_rule": rule?}."""
    out = {}
    if name and len(name.strip()) >= 3:
        f = fold(name)
        for l in light_rules()["lights"]:
            if l["id"] == f.replace(" ", "_") or any(fold(a) in f or f in fold(a) for a in l["names"]):
                out["light"] = l
                break
    if colour:
        out["colour_rule"] = colour_rule(colour)
    return out


LIGHT_NAMES = {
    "oil_pressure": ("Témoin de pression d'huile", "Oil pressure warning light"),
    "coolant_temperature": ("Témoin de température du liquide de refroidissement", "Coolant temperature warning light"),
    "brake_system": ("Témoin de freinage", "Brake system warning light"),
    "charging_battery": ("Témoin de charge de la batterie", "Battery / charging warning light"),
    "power_steering": ("Témoin de direction assistée", "Power steering warning light"),
    "engine_check": ("Témoin de défaillance moteur", "Check engine light"),
    "abs": ("Témoin ABS", "ABS warning light"),
    "airbag": ("Témoin airbag", "Airbag (SRS) warning light"),
    "stability_control": ("Témoin ESP", "ESP / stability control light"),
    "tyre_pressure": ("Témoin de pression des pneus", "Tyre pressure warning light"),
    "glow_plug": ("Témoin de préchauffage", "Glow plug light"),
    "particulate_filter": ("Témoin du filtre à particules", "Particulate filter (DPF) light"),
    "low_fuel": ("Témoin de réserve de carburant", "Low fuel light"),
    "seat_belt": ("Témoin de ceinture de sécurité", "Seat belt reminder"),
    "door_open": ("Témoin de porte ouverte", "Door open light"),
    "master_warning": ("Témoin d'alerte général", "Master warning light"),
}


def light_name(light_id, lang="fr", default=None):
    names = LIGHT_NAMES.get(light_id)
    if not names:
        return default or light_id
    return names[0] if lang == "fr" else names[1]


def rule_text(rule, field, lang="fr"):
    """French wording of a rule field when it exists (why_fr, checks_fr), else the English one."""
    if not rule:
        return [] if field == "checks" else ""
    return rule.get(f"{field}_fr") or rule.get(field) if lang == "fr" else rule.get(field)


_LIGHT_WORDS = re.compile(r"\b(voyant|voyants|temoin|temoins|light|lights|lampe|warning|"
                          r"allume|allumee|s'allume|clignote|flashing)\b")
_COLOUR_WORDS = {"red": r"\b(rouge|red)\b", "amber": r"\b(orange|amber|jaune|yellow)\b"}


def lights_in_text(text):
    """Warning lights named in a message (only when the message talks about a light at all):
    [{"light_id", "name", "colour"}]; a colour is attached only when one light is named."""
    f = fold(text or "")
    if not _LIGHT_WORDS.search(f):
        return []
    found = []
    for rule in light_rules()["lights"]:
        if any(re.search(r"(?<![a-z0-9])" + re.escape(fold(k)) + r"(?![a-z0-9])", f) for k in rule.get("keywords", [])):
            found.append({"light_id": rule["id"], "name": rule["names"][0], "colour": None})
    colours = [c for c, rx in _COLOUR_WORDS.items() if re.search(rx, f)]
    if len(found) == 1 and len(colours) == 1:
        found[0]["colour"] = colours[0]
    return found


def normalise_colour(c):
    """Map any colour word to red | amber | green | blue | white | None."""
    if not c:
        return None
    f = fold(c)
    for k, words in {"red": ("red", "rouge"), "amber": ("amber", "orange", "yellow", "jaune", "ambre"),
                     "green": ("green", "vert"), "blue": ("blue", "bleu"), "white": ("white", "blanc")}.items():
        if any(w in f for w in words):
            return k
    return None


URGENCY_RANK = {"monitor": 0, "info": 0, "soon": 1, "stop": 2}


def max_urgency(*levels):
    levels = [("monitor" if l == "info" else l) for l in levels if l]
    return max(levels, key=lambda l: URGENCY_RANK.get(l, 1)) if levels else "monitor"


# ------------------------------------------------------------------ vision / audio class maps
@lru_cache(maxsize=1)
def vision_classes():
    return _json("vision_classes.json")["classes"]


def vision_class(name_or_index):
    vc = vision_classes()
    if isinstance(name_or_index, int):
        return next((dict(v, label=k) for k, v in vc.items() if v["index"] == name_or_index), None)
    if name_or_index in vc:
        return dict(vc[name_or_index], label=name_or_index)
    f = fold(name_or_index)
    return next((dict(v, label=k) for k, v in vc.items() if fold(k) == f or v["light_id"] == f
                 or fold(v["short"]) == f), None)


@lru_cache(maxsize=1)
def audio_labels():
    return _json("audio_classes.json")["labels"]


# ------------------------------------------------------------------ OBDex fault codes
DTC_RE = re.compile(r"\b([PBCU][0-3][0-9A-F]{3})\b", re.I)


def extract_dtcs(*texts):
    return sorted({m.upper() for t in texts if t for m in DTC_RE.findall(str(t))})


@lru_cache(maxsize=1)
def obdex():
    path = PKG_DATA / "obdex_generic.min.json.gz"
    if not path.exists():
        return {}
    with gzip.open(path, "rt", encoding="utf-8") as f:
        return {r["code"]: r for r in json.load(f)}


def lookup_dtc(code, lang="en"):
    """Same contract as the retrieval API's GET /dtc/{code}."""
    r = obdex().get(code.upper())
    if not r:
        return {"code": code.upper(), "found": False, "family": dtc_family(code)}

    def pick(d):
        return (d.get(lang) or d.get("en")) if isinstance(d, dict) else d
    return {"code": r["code"], "found": True, "category": r.get("category"), "title": pick(r.get("title", {})),
            "description": pick(r.get("description", {})),
            "common_causes": [{"cause": pick(c.get("label", {})), "likelihood": c.get("likelihood")}
                              for c in r.get("common_causes", [])],
            "symptoms": [pick(s) for s in r.get("symptoms", [])],
            "flags": r.get("flags", {}), "repair": r.get("repair", {}),
            "related_codes": r.get("related_codes", []), "family": dtc_family(code),
            "source": "OBDex (CC0), SAE J2012 generic codes"}


_SYSTEM = {"P": ("Powertrain", "Groupe motopropulseur"), "B": ("Body", "Carrosserie"),
           "C": ("Chassis", "Châssis"), "U": ("Network", "Réseau / communication")}
_P_GROUPS = {"0": ("Fuel and air metering, auxiliary emission controls", "Dosage air / carburant, antipollution auxiliaire"),
             "1": ("Fuel and air metering", "Dosage air / carburant"),
             "2": ("Fuel and air metering (injector circuit)", "Dosage air / carburant (circuit injecteurs)"),
             "3": ("Ignition system or misfire", "Allumage ou ratés de combustion"),
             "4": ("Auxiliary emission controls", "Systèmes antipollution auxiliaires"),
             "5": ("Vehicle speed, idle control and auxiliary inputs", "Vitesse véhicule, régulation du ralenti, entrées auxiliaires"),
             "6": ("Computer and output circuits", "Calculateur et circuits de sortie"),
             "7": ("Transmission", "Transmission"), "8": ("Transmission", "Transmission"),
             "9": ("Transmission", "Transmission"), "A": ("Hybrid propulsion", "Propulsion hybride"),
             "B": ("Hybrid propulsion", "Propulsion hybride"), "C": ("Hybrid propulsion", "Propulsion hybride")}


def dtc_family(code):
    """SAE J2012 family of a code: system letter, generic / manufacturer, and (P0 codes) the subsystem."""
    c = str(code).upper()
    if not DTC_RE.fullmatch(c):
        return None
    sys_en, sys_fr = _SYSTEM[c[0]]
    generic = c[1] in "02" or (c[0] == "P" and c[1] == "3" and c[2] in "456789")
    fam = {"system": sys_en, "system_fr": sys_fr, "scope": "generic (SAE)" if generic else "manufacturer-specific",
           "group": c[:3] + "xx"}
    if c[0] == "P" and c[1] in "02":
        g = _P_GROUPS.get(c[2])
        if g:
            fam["subsystem"], fam["subsystem_fr"] = g
    return fam


# ------------------------------------------------------------------ language
LANGUAGES = ("fr", "en")
_FR = re.compile(r"\b(le|la|les|des|une|est|voyant|moteur|voiture|quand|allumé|bruit|je|mon|ma|sur|pas|avec|"
                 r"et|il|elle|du|au|de)\b", re.I)
_EN = re.compile(r"\b(the|is|my|car|light|when|engine|noise|on|and|with|it|not|a|of|has)\b", re.I)


def detect_language(text, default="fr"):
    """French or English (the only languages the app supports)."""
    fr, en = len(_FR.findall(text or "")), len(_EN.findall(text or ""))
    if fr == en == 0:
        return default if default in LANGUAGES else "fr"
    return "fr" if fr >= en else "en"

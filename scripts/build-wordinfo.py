"""Build public/content/wordinfo.json: word forms (变形), word root (词根) and related words (同族词)
for every lesson word, shown on the word card after the meaning.

Forms come from ECDICT (same dictionary as build-glossary.py); roots and related words are
hand-written in content-src/word-roots.json.

    python3 scripts/build-wordinfo.py /tmp/ecdict.csv
"""
import csv, json, os, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
CONTENT = os.path.join(ROOT, "public", "content")
csv.field_size_limit(10**8)
LABEL = {"p": "过去式", "d": "过去分词", "i": "-ing", "3": "第三人称", "s": "复数", "r": "比较级", "t": "最高级"}
ORDER = "s3pdirt"


def main(path):
    idx = json.load(open(os.path.join(CONTENT, "index.json")))
    words, pos = [], {}
    for w in idx["weeks"]:
        for day in json.load(open(os.path.join(CONTENT, w["file"])))["days"]:
            if not day.get("review"):
                words += [x["w"] for x in day["words"]]
                pos.update({x["w"]: x["pos"] for x in day["words"]})
    want = {w.lower() for w in words if " " not in w}
    d = {}
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            k = row["word"].strip().lower()
            if k in want and k not in d: d[k] = row
    roots = json.load(open(os.path.join(ROOT, "content-src", "word-roots.json"), encoding="utf-8"))
    out, missing = {}, []
    for w in words:
        info = {}
        src = roots.get(w, {})
        if "forms" in src:
            info["f"] = src["forms"]
        elif w.lower() in d:
            ex = dict(x.split(":", 1) for x in (d[w.lower()].get("exchange") or "").split("/") if ":" in x)
            # only the forms that fit how the word is used in the lesson (dizzy is an adjective, not a verb)
            ps = pos.get(w, "")
            allowed = set()
            if "n." in ps: allowed |= {"s"}
            if "v." in ps: allowed |= {"3", "p", "d", "i"}
            if "adj." in ps: allowed |= {"r", "t"}
            forms, where = [], {}
            for code in ORDER:
                v = ex.get(code)
                if not v or code not in allowed or v.lower() == w.lower(): continue
                if v.lower() in where:   # same spelling, e.g. delays = plural and 3rd person; delayed = past and past participle
                    where[v.lower()][0] += " / " + LABEL[code]; continue
                item = [LABEL[code], v]; forms.append(item); where[v.lower()] = item
            if forms: info["f"] = forms
        if src.get("r"): info["r"] = src["r"]
        if src.get("fam"): info["fam"] = src["fam"]
        if not src: missing.append(w)
        if info: out[w] = info
    with open(os.path.join(CONTENT, "wordinfo.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(out)} of {len(words)} words have extra info "
          f"({sum('f' in v for v in out.values())} with forms, {sum('r' in v for v in out.values())} with roots, "
          f"{sum('fam' in v for v in out.values())} with related words)")
    if missing: print("no roots/related words written for:", ", ".join(missing))


if __name__ == "__main__":
    if len(sys.argv) != 2: sys.exit("usage: python3 scripts/build-wordinfo.py /path/to/ecdict.csv")
    main(sys.argv[1])

"""Build public/content/glossary.json: pronunciation + Chinese meaning for every word
and phrase in the lesson sentences, so the learner can tap any word to look it up.

Source dictionary: ECDICT (https://github.com/skywind3000/ECDICT, MIT licence).
It is large (66 MB) so it is not kept in this repo. Download it once, then run:

    curl -L -o /tmp/ecdict.csv https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv
    python3 scripts/build-glossary.py /tmp/ecdict.csv

Run it again whenever a new week is added.

Output: {"e": {key: entry}, "f": {surface: [key, base]}, "p": [phrase keys]}
  entry = {"i": IPA, "m": meaning, "u": 1 if uncommon (highlighted), "l": 1 if a lesson word,
           "b": base form (e.g. sigh for sighed), "x": more dictionary meanings}
"""
import csv, json, re, sys, os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
CONTENT = os.path.join(ROOT, "public", "content")
csv.field_size_limit(10**8)

# People and places in the stories: not looked up.
NAMES = {
    "mia", "leo", "nok", "anna", "chen", "mu", "bangkok", "shanghai", "suzhou", "tokyo", "shinjuku",
    "shibuya", "hakone", "fuji", "kawaguchi", "pudong", "bund", "chengdu", "beijing", "nanjing", "oriental",
    "irasshaimase",
}
# Multi-word expressions to treat as one item. Lesson phrases (e.g. "boarding pass") are added automatically.
EXTRA_PHRASES = [
    "by the way", "after all", "no way", "in the end", "on time", "at once", "at first", "burst out laughing",
    "out loud", "on holiday", "take off", "pay back", "move out", "come back", "give up", "look after",
    "find out", "pick up", "hold on", "cross out", "go for it", "of course", "a lot of", "calm down",
    "take a deep breath", "thumbs-up", "raise an eyebrow", "fall asleep", "wake up", "sit down", "stand up",
    "in disguise", "check in", "point at", "used to", "ought to", "rice wine", "sticky rice", "stinky tofu",
    "meal voucher", "front desk", "department store", "sore throat", "chest infection", "voice message",
    "sticky note", "day off", "fresh air", "fully booked", "look on the bright side", "slept through",
    "hold up", "go red", "set an alarm", "on your left", "by the time",
]
TOKEN = re.compile(r"[^\W\d_]+(?:[-'’][^\W\d_]+)*")
LEMMA_NOTE = re.compile(r"([A-Za-z]+)\s*的(过去式|过去分词|现在分词|第三人称单数|复数|比较级|最高级|现在时|过去)")
COMMON_EXTRA = {"am", "is", "are", "was", "were", "be", "been", "being", "does", "did", "has", "had", "wow", "hmm", "ha", "oh", "ok"}
plain = lambda w: w.translate(str.maketrans("éèêàâîïôûç", "eeeaaiiouc"))


def load_ecdict(path):
    d = {}
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            w = row["word"].strip().lower()
            if w and w not in d:
                d[w] = row
    return d


def meaning(row):
    lines = [l.strip() for l in (row.get("translation") or "").replace("\\n", "\n").split("\n") if l.strip()]
    main = [l for l in lines if not l.startswith("[")] or [re.sub(r"^\[[^\]]*\]\s*", "", l) for l in lines[:1]]
    out = []
    for l in main[:3]:
        l = re.sub(r"\s+", " ", l)
        if len(l) > 38:  # keep only the first few senses
            keep, n = [], 0
            for p in re.split(r"[，,；;]", l):
                if n + len(p) > 34 and keep: break
                keep.append(p.strip()); n += len(p) + 1
            l = "，".join(keep)
        out.append(l)
    return "\n".join(out)


def ipa(row):
    p = (row.get("phonetic") or "").strip().split(";")[0].strip()
    return f"/{p}/" if p else ""


def rank(row):
    r = [x for x in (int(row.get("frq") or 0), int(row.get("bnc") or 0)) if x > 0]
    return min(r) if r else 0


def lemma_of(word, d):
    """Base form of an inflected word (sighed -> sigh, women -> woman).
    First from the dictionary's own note such as 'sigh的过去式'; otherwise from its form table,
    but only when the surface word isn't a common word of its own (number is not 'more numb')."""
    row = d.get(word)
    if not row: return word
    m = LEMMA_NOTE.search((row.get("translation") or "").replace("\\n", "\n"))
    if m and m.group(1).lower() != word and m.group(1).lower() in d:
        return m.group(1).lower()
    ex = dict(x.split(":", 1) for x in (row.get("exchange") or "").split("/") if ":" in x)
    base = (ex.get("0") or "").lower()
    if base and base != word and base in d and not is_common(word, row):
        brow = d[base]
        forms = {v.lower() for k, v in (x.split(":", 1) for x in (brow.get("exchange") or "").split("/") if ":" in x)}
        real = bool((brow.get("tag") or "").strip()) or 0 < rank(brow) <= 20000
        if word in forms and real:
            return base
    return word


def is_common(word, row):
    if "'" in word or len(word) <= 2 or word in COMMON_EXTRA: return True
    tag = (row.get("tag") or "").split()
    return "zk" in tag or 0 < rank(row) <= 2500


def main(path):
    d = load_ecdict(path)
    idx = json.load(open(os.path.join(CONTENT, "index.json")))
    weeks = [json.load(open(os.path.join(CONTENT, w["file"]))) for w in idx["weeks"]]

    lesson, texts = {}, []
    for wk in weeks:
        for day in wk["days"]:
            for w in day["words"]:
                lesson.setdefault(w["w"].lower(), (w["ipa"], w["pos"], w["zh"]))
            for part in day["story"]:
                texts += [l[0] for l in part["lines"]]
            texts += day["shadow"]
            for t in day["role"]["turns"]:
                texts += [t["agent"], t["model"]]

    entries, forms, missing = {}, {}, set()

    def lesson_entry(key):
        ip, pos, zh = lesson[key]
        e = {"i": ip, "m": f"{pos} {zh}", "u": 1, "l": 1}
        if key in d and meaning(d[key]): e["x"] = meaning(d[key])
        return e

    def word_entry(low):
        """Entry for one surface word: returns (entry key, base form) or None."""
        w = plain(low)
        if w in lesson:
            entries.setdefault(w, lesson_entry(w)); return w, w
        base = lemma_of(w, d)
        if base in lesson:
            entries.setdefault(base, lesson_entry(base)); return base, base
        own = d.get(w)
        # a common word with its own meaning (left, felt...) keeps it; the base form is shown as a note
        key = w if (own and meaning(own) and is_common(w, own) and base != w) else (base if base in d and meaning(d[base]) else w)
        row = d.get(key)
        if not row or not meaning(row): return None
        if key not in entries:
            entries[key] = {"i": ipa(row), "m": meaning(row), "u": 0 if (is_common(key, row) or is_common(w, d.get(w, row))) else 1}
            if key == w and base != w: entries[key]["b"] = base
        return key, base

    for text in texts:
        for tok in TOKEN.findall(text):
            low = tok.lower().replace("’", "'")
            if len(low) == 1 and low not in ("a", "i"): continue
            stem = re.sub(r"'s$", "", low)
            if stem in NAMES: continue
            r = word_entry(low) or (word_entry(stem) if stem != low else None)
            if not r:
                if "'" not in low: missing.add(low)
                continue
            key, base = r
            if key != low or base != low: forms[low] = [key, base]

    def base_seq(text):
        return [forms[t][1] if t in forms else t for t in (x.lower().replace("’", "'") for x in TOKEN.findall(text))]

    phrase_src = sorted({p for p in lesson if " " in p} | set(EXTRA_PHRASES))
    seqs = [base_seq(t) for t in texts]
    phrases = set()
    for p in phrase_src:
        pw = base_seq(p); n = len(pw); key = " ".join(pw)
        if not any(seq[i:i + n] == pw for seq in seqs for i in range(len(seq) - n + 1)): continue
        if p in lesson: entries[key] = lesson_entry(p)
        elif p in d and meaning(d[p]): entries[key] = {"i": ipa(d[p]), "m": meaning(d[p]), "u": 1}
        elif key in d and meaning(d[key]): entries[key] = {"i": ipa(d[key]), "m": meaning(d[key]), "u": 1}
        else: missing.add("phrase: " + p); continue
        phrases.add(key)

    out = {"e": entries, "f": forms, "p": sorted(phrases)}
    with open(os.path.join(CONTENT, "glossary.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    unc = sum(1 for e in entries.values() if e["u"])
    print(f"{len(entries)} entries ({unc} highlighted), {len(forms)} word forms, {len(phrases)} phrases")
    if missing: print("not found:", ", ".join(sorted(missing)))


if __name__ == "__main__":
    if len(sys.argv) != 2: sys.exit("usage: python3 scripts/build-glossary.py /path/to/ecdict.csv")
    main(sys.argv[1])

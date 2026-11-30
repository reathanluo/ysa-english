// Checks all lesson content for duplicates and format mistakes.
// Run: node scripts/validate.js   (exits with code 1 if anything is wrong)
const fs = require("fs");
const path = require("path");
const dir = path.join(__dirname, "..", "public", "content");
const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
const errors = [], warnings = [];
const seen = { word: new Map(), title: new Map(), grammar: new Map(), line: new Map(), shadow: new Map(), model: new Map(), mc: new Map() };
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9一-鿿 ]+/g, "").replace(/\s+/g, " ").trim();
function track(kind, key, where) {
  const k = norm(key); if (!k) return;
  if (seen[kind].has(k)) errors.push(`Duplicate ${kind} "${key}" in ${where} (also in ${seen[kind].get(k)})`);
  else seen[kind].set(k, where);
}
let totalNew = 0, episodes = 0;
for (const w of index.weeks) {
  const week = JSON.parse(fs.readFileSync(path.join(dir, w.file), "utf8"));
  const weekWords = new Set();
  for (const d of week.days) {
    episodes++;
    const where = `Week ${week.week} Day ${d.id} (${d.title})`;
    for (const f of ["id", "title", "emoji", "place", "teaser", "next", "words", "story", "grammar", "shadow", "role"]) if (d[f] == null) errors.push(`${where}: missing ${f}`);
    track("title", d.title, where);
    if (d.words.length !== 8) errors.push(`${where}: has ${d.words.length} words (expected 8)`);
    for (const x of d.words) {
      for (const f of ["w", "ipa", "pos", "zh", "ex", "exzh"]) if (!x[f]) errors.push(`${where}: word "${x.w}" missing ${f}`);
      if (d.review) { if (!weekWords.has(norm(x.w))) errors.push(`${where}: review word "${x.w}" was not taught earlier this week`); }
      else { track("word", x.w, where); weekWords.add(norm(x.w)); totalNew++; }
    }
    if (d.story.length < 3) errors.push(`${where}: story has only ${d.story.length} parts`);
    for (const c of d.story) {
      for (const l of c.lines) { if (l.length !== 2 || !l[0] || !l[1]) errors.push(`${where}: bad story line ${JSON.stringify(l)}`); track("line", l[0], where); }
      if (new Set(c.q.o.map(norm)).size !== c.q.o.length) errors.push(`${where}: repeated options in "${c.q.q}"`);
    }
    track("grammar", d.grammar.title, where);
    if (d.grammar.ex.length !== 4) errors.push(`${where}: grammar has ${d.grammar.ex.length} exercises (expected 4)`);
    for (const e of d.grammar.ex) {
      if (e.type === "mc") { track("mc", e.q, where); if (new Set(e.o.map(norm)).size !== e.o.length) errors.push(`${where}: repeated options in "${e.q}"`); }
      else if (e.type === "build") { if (/ \.$/.test(e.ans)) errors.push(`${where}: build answer ends with a full stop: "${e.ans}"`); if (e.ans.split(" ").length > 14) warnings.push(`${where}: long build answer (${e.ans.split(" ").length} tokens)`); }
      else errors.push(`${where}: unknown exercise type ${e.type}`);
    }
    if (d.shadow.length !== 5) errors.push(`${where}: ${d.shadow.length} shadowing lines (expected 5)`);
    d.shadow.forEach((s) => track("shadow", s, where));
    if (d.role.turns.length !== 5) errors.push(`${where}: ${d.role.turns.length} role-play turns (expected 5)`);
    d.role.turns.forEach((t) => { if (!t.agent || !t.intent || !t.model) errors.push(`${where}: incomplete role-play turn`); track("model", t.model, where); });
  }
}
// near-duplicates: one new word contained in another (e.g. "announce" / "announcement")
const words = [...seen.word.keys()];
for (const a of words) for (const b of words) if (a !== b && a.length >= 5 && b.startsWith(a)) warnings.push(`Similar words: "${a}" (${seen.word.get(a)}) and "${b}" (${seen.word.get(b)})`);
console.log(`${index.weeks.length} weeks · ${episodes} episodes · ${totalNew} new words`);
warnings.forEach((w) => console.log("WARN  " + w));
errors.forEach((e) => console.log("ERROR " + e));
if (errors.length) { console.log(`\n${errors.length} error(s)`); process.exit(1); }
console.log("No duplicates or format problems found.");

// Turns a compact lesson source (content-src/weekN.js) into public/content/weekN.json.
// Run: node scripts/build-week.js 2
//
// Source format, one call per episode:
// ep({ id, title, emoji, place, teaser, next, review?,
//      words:  [[word, ipa, pos, 中文, example, 例句], ...],          // 8 words
//      story:  [[[en, zh], [en, zh], ...], question, [right, wrong, wrong, wrong]], ...],
//      grammar:{ title, en, zh, form: [...], ex: [["mc", question, [right, ...]], ["build", 中文, "answer words"]] },
//      shadow: [5 sentences],
//      role:   [scene, [[agent line, 你要说, model answer], ...]] })
const fs = require("fs");
const path = require("path");
const n = process.argv[2];
if (!n) { console.error("usage: node scripts/build-week.js <week number>"); process.exit(1); }
const days = [];
let meta = {};
const ep = (e) => days.push({
  id: e.id, title: e.title, emoji: e.emoji, place: e.place, ...(e.review ? { review: true } : {}),
  teaser: e.teaser, next: e.next,
  words: e.words.map(([w, ipa, pos, zh, ex, exzh]) => ({ w, ipa, pos, zh, ex, exzh })),
  story: e.story.map(([lines, q, o]) => ({ lines, q: { q, o } })),
  grammar: { ...e.grammar, ex: e.grammar.ex.map(([type, a, b]) => (type === "mc" ? { type, q: a, o: b } : { type, zh: a, ans: b })) },
  shadow: e.shadow,
  role: { scene: e.role[0], turns: e.role[1].map(([agent, intent, model]) => ({ agent, intent, model })) },
});
const week = (m) => (meta = m);
const src = fs.readFileSync(path.join(__dirname, "..", "content-src", `week${n}.js`), "utf8");
new Function("ep", "week", src)(ep, week);
const out = { week: +n, title: meta.title, days };
fs.writeFileSync(path.join(__dirname, "..", "public", "content", `week${n}.json`), JSON.stringify(out, null, 1));
const idxPath = path.join(__dirname, "..", "public", "content", "index.json");
const idx = JSON.parse(fs.readFileSync(idxPath, "utf8"));
if (!idx.weeks.some((w) => w.week === +n)) { idx.weeks.push({ week: +n, file: `week${n}.json` }); idx.weeks.sort((a, b) => a.week - b.week); }
fs.writeFileSync(idxPath, JSON.stringify(idx));
console.log(`Week ${n}: ${days.length} episodes written`);

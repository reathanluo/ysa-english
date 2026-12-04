/* Ysa's English Trip — website front end (no build step, no outside scripts or fonts). */
(() => {
"use strict";

// ================= small helpers =================
const $ = (id) => document.getElementById(id);
const app = $("app");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const today = () => ymd(new Date());
const addDays = (day, n) => { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate() + n); return ymd(d); };
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const STAGES = 7;

async function api(path, body) {
  const opt = body === undefined ? { credentials: "same-origin" }
    : { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  let r;
  try { r = await fetch("/api/" + path, opt); } catch (e) { throw new Error("网络连接失败，请检查网络后再试"); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(data.error || "出错了 (" + r.status + ")"); e.status = r.status; throw e; }
  return data;
}
// Render a screen. Animate only when the screen actually changes (not on small re-renders).
let lastScreen = "";
function render(html, screenKey) { closeGloss(); app.innerHTML = html; anim(screenKey); }
function anim(screenKey) {
  if (screenKey === lastScreen) return;
  lastScreen = screenKey;
  // In a lesson or review, go to the top of the card (just under the slim header), not the top of the page.
  const inStudy = /^(lesson|review)-/.test(screenKey);
  const top = inStudy ? Math.max(0, app.getBoundingClientRect().top + window.scrollY - 8) : 0;
  if (inStudy && window.scrollY <= top) return;   // already showing the card's top: don't move
  window.scrollTo({ top, behavior: "instant" in window ? "instant" : "auto" });
}
function confetti() { return;
  if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = document.createElement("div"); box.className = "confetti";
  const colors = ["#e0412b", "#ffd23f", "#0b6b5c", "#3fc2a8", "#ff8a65"];
  for (let i = 0; i < 70; i++) {
    const p = document.createElement("i");
    p.style.left = Math.random() * 100 + "%"; p.style.background = colors[i % colors.length];
    p.style.animationDelay = Math.random() * 0.5 + "s"; p.style.animationDuration = 1.8 + Math.random() * 1.4 + "s";
    p.style.setProperty("--dx", (Math.random() * 160 - 80).toFixed(0) + "px"); p.style.setProperty("--r", (Math.random() * 720 - 360).toFixed(0) + "deg");
    box.appendChild(p);
  }
  document.body.appendChild(box); setTimeout(() => box.remove(), 3600);
}
function toast(msg, ms = 3500) {
  let t = $("toast");
  if (!t) { t = document.createElement("div"); t.id = "toast"; t.style.cssText = "position:fixed;left:16px;right:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));background:#141414;color:#fff;padding:14px 16px;border-radius:12px;font-size:15px;z-index:9;max-width:560px;margin:0 auto"; document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => (t.hidden = true), ms);
}
// Save calls that must not be lost: retry quietly, queue in localStorage if offline.
const QKEY = "ysaTrip.queue";
function queue() { try { return JSON.parse(localStorage.getItem(QKEY) || "[]"); } catch { return []; } }
function setQueue(q) { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch {} }
async function send(path, body) {
  try { await api(path, body); return true; }
  catch (e) {
    if (e.status === 401) { showLogin(); return false; }
    if (e.status && e.status < 500) { toast(e.message); return false; }
    setQueue([...queue(), { path, body }]); toast("网络不太好，进度先存在本机，联网后会自动上传");
    return false;
  }
}
async function flushQueue() {
  const q = queue(); if (!q.length) return;
  const left = [];
  for (const item of q) { try { await api(item.path, item.body); } catch (e) { if (!e.status || e.status >= 500) left.push(item); } }
  setQueue(left);
}

// ================= speech (browser voices) =================
const TTS = typeof window.speechSynthesis !== "undefined" && typeof window.SpeechSynthesisUtterance !== "undefined";
const NOVELTY = /Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Fred|Junior|Ralph|Kathy|Grandma|Grandpa|Eddy|Flo|Reed|Rocko|Sandy|Shelley/i;
const GOOD = /Ava|Samantha|Allison|Evan|Zoe|Nathan|Joelle|Nicky|Susan|Tom|Google US English|Aria|Jenny|Guy|Michelle|Emma|Andrew|Brian/i;
function englishVoices() { try { return speechSynthesis.getVoices().filter((v) => /^en([-_]|$)/i.test(v.lang) && !NOVELTY.test(v.name)); } catch { return []; } }
function voiceScore(v) { let n = 0; if (/en[-_]US/i.test(v.lang)) n += 50; if (/Premium|Enhanced|Neural|Natural|Online/i.test(v.name)) n += 40; if (GOOD.test(v.name)) n += 30; return n; }
function pickVoice() { const v = englishVoices(); if (!v.length) return null; const want = S.settings.voice; if (want) { const m = v.find((x) => x.name === want); if (m) return m; } return v.slice().sort((a, b) => voiceScore(b) - voiceScore(a))[0]; }
function speechText(t) { return t.replace(/["“”]/g, "").replace(/\b([A-Z]{2})(\d{3,4})\b/g, (m, a, d) => a.split("").join(" ") + " " + d.split("").join(" ")); }
function utter(text) { const u = new SpeechSynthesisUtterance(speechText(text)); const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "en-US"; u.rate = 0.95 * (S.settings.rate || 1); return u; }
function noAudio() { toast("🔇 这里播放不了声音，请用 Safari 或 Chrome 打开网站。"); }
function say(text, el) {
  if (!TTS) return noAudio();
  try {
    speechSynthesis.cancel(); const u = utter(text);
    if (el) { document.querySelectorAll(".speaking").forEach((x) => x.classList.remove("speaking")); el.classList.add("speaking"); u.onend = () => el.classList.remove("speaking"); }
    speechSynthesis.speak(u);
  } catch {}
}
function stopSpeech() { try { speechSynthesis.cancel(); } catch {} try { if (activeRec) (activeRec.abort || activeRec.stop).call(activeRec); } catch {} }
if (TTS) { try { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => { if (view === "home") home(); }; } catch {} }

// ================= app state =================
let S = null;          // server state for the signed-in learner
let ME = null;         // signed-in user
let WEEKS = [];        // content
let EPISODES = [];     // flattened [{week, ...day}]
let view = "loading";
const epKey = (e) => e.week + "-" + e.id;
function wordMap() { const m = {}; EPISODES.forEach((e) => (e.words || []).forEach((w) => { if (!m[w.w]) m[w.w] = w; })); return m; }
// Meaning of any saved word: lesson words have a full card; looked-up words come from the glossary.
function meaningOf(word) {
  const W = wordMap(); if (W[word]) return W[word];
  const e = G && G.e[word.toLowerCase()];
  return { w: word, ipa: (e && e.i) || "", zh: e ? e.m.split("\n").slice(0, 2).join("；") : "", ex: "", exzh: "" };
}
function doneMap() { const m = {}; (S.lessons || []).forEach((l) => { const k = l.week + "-" + l.day_id; if (!m[k]) m[k] = l.day; }); return m; }
function dueList() { const t = today(); return S.words.filter((w) => w.due <= t).map((w) => w.word); }
function streak() {
  const days = new Set(S.studyDays.map((d) => d.day)); let n = 0; let d = today();
  if (!days.has(d)) d = addDays(d, -1);
  while (days.has(d)) { n++; d = addDays(d, -1); }
  return n;
}
function nextEpisode() { const done = doneMap(); return EPISODES.find((e) => !done[epKey(e)]); }

// ================= word forms, roots, related words =================
let WI = {};
function wordInfoHTML(word) {
  const x = WI[word]; if (!x) return "";
  let h = `<div class="winfo">`;
  if (x.f && x.f.length) h += `<div class="wi-row"><span class="wi-k">变形</span><div class="wi-forms">${x.f.map(([k, v]) => `<button class="wi-chip" data-sayw="${esc(v)}"><small>${esc(k)}</small>${esc(v)}</button>`).join("")}</div></div>`;
  if (x.r) h += `<div class="wi-row"><span class="wi-k">词根</span><div>${esc(x.r)}</div></div>`;
  if (x.fam && x.fam.length) h += `<div class="wi-row"><span class="wi-k">相关词</span><div class="wi-fam">${x.fam.map(([w, zh]) => `<div><button class="wi-w" data-sayw="${esc(w)}">${esc(w)}</button> <span class="note">${esc(zh)}</span></div>`).join("")}</div></div>`;
  return h + `</div>`;
}
document.addEventListener("click", (ev) => { const b = ev.target.closest && ev.target.closest("[data-sayw]"); if (b) say(b.dataset.sayw); });

// ================= 生词本 (word notebook) =================
const isStarred = (word) => S && S.words.some((w) => w.word === word && w.starred);
function starBtn(word) { const on = isStarred(word); return `<button class="star ${on ? "on" : ""}" data-star="${esc(word)}">${on ? "★ 已在生词本" : "☆ 加入生词本"}</button>`; }
function toggleStar(word) {
  const on = !isStarred(word);
  let x = S.words.find((w) => w.word === word);
  if (on && !x) { x = { word, stage: 0, due: addDays(today(), 1), first_learned: today(), lapses: 0, known: 0, starred: 1, source: "lookup" }; S.words.push(x); }
  else if (x) {
    x.starred = on ? 1 : 0;
    if (!on && x.source === "lookup") S.words = S.words.filter((w) => w !== x);   // only looked up, never learned in a lesson: remove it
  }
  send("words/star", { word, starred: on, today: today() });
  document.querySelectorAll("[data-star]").forEach((b) => { if (b.dataset.star === word) { b.classList.toggle("on", on); b.textContent = on ? "★ 已在生词本" : "☆ 加入生词本"; } });
  toast(on ? "已加入生词本，会按遗忘曲线复习" : "已从生词本移除");
  return on;
}
document.addEventListener("click", (ev) => { const b = ev.target.closest && ev.target.closest("[data-star]"); if (b && S && ME && ME.role !== "coach") { ev.stopPropagation(); toggleStar(b.dataset.star); if (view === "progress" && P.tab === "notebook") progress(); } });

// ================= tap-a-word dictionary =================
let G = null;               // glossary: {e: entries, f: forms, p: phrases}
const PH = new Map();       // first base word -> phrases (as arrays), longest first
const WORD_RE = /[\p{L}]+(?:[-'’][\p{L}]+)*/gu;
const FORM_NAMES = {};
function buildPhraseIndex() {
  PH.clear();
  for (const p of G.p) { const a = p.split(" "); if (!PH.has(a[0])) PH.set(a[0], []); PH.get(a[0]).push(a); }
  for (const list of PH.values()) list.sort((x, y) => y.length - x.length);
}
const lowOf = (w) => w.toLowerCase().replace(/’/g, "'");
function lookup(surface) {
  if (!G) return null;
  const low = lowOf(surface);
  const f = G.f[low] || G.f[low.replace(/'s$/, "")];
  const key = f ? f[0] : G.e[low] ? low : G.e[low.replace(/'s$/, "")] ? low.replace(/'s$/, "") : null;
  if (!key || !G.e[key]) return null;
  return { key, base: f ? f[1] : low, e: G.e[key] };
}
// Turn a sentence into HTML where every known word (and phrase) can be tapped.
function rich(text) {
  if (!G) return esc(text);
  const toks = []; let last = 0, m;
  WORD_RE.lastIndex = 0;
  while ((m = WORD_RE.exec(text))) { toks.push({ s: m.index, e: m.index + m[0].length, w: m[0] }); }
  const base = toks.map((t) => { const low = lowOf(t.w); const f = G.f[low]; return f ? f[1] : low; });
  let out = "", i = 0;
  while (i < toks.length) {
    const t = toks[i];
    out += esc(text.slice(last, t.s));
    let used = 0, key = null;
    for (const ph of PH.get(base[i]) || []) {
      if (i + ph.length > toks.length) continue;
      let ok = true;
      for (let j = 0; j < ph.length && ok; j++) {
        if (base[i + j] !== ph[j]) ok = false;
        else if (j > 0 && !/^[\s-]*$/.test(text.slice(toks[i + j - 1].e, toks[i + j].s))) ok = false;
      }
      if (ok) { used = ph.length; key = ph.join(" "); break; }
    }
    if (used > 1) {
      const end = toks[i + used - 1].e; const e = G.e[key];
      out += `<span class="wd ph ${e.u ? "hl" : ""} ${e.l ? "lw" : ""}" data-k="${esc(key)}">${esc(text.slice(t.s, end))}</span>`;
      last = end; i += used; continue;
    }
    const r = lookup(t.w);
    out += r ? `<span class="wd ${r.e.u ? "hl" : ""} ${r.e.l ? "lw" : ""}" data-k="${esc(r.key)}">${esc(t.w)}</span>` : esc(t.w);
    last = t.e; i++;
  }
  return out + esc(text.slice(last));
}
// The word saved to 生词本 from the pop-up: the lesson word if it is one, otherwise the dictionary form.
function glossWord(key) { const lw = Object.keys(wordMap()).find((w) => w.toLowerCase() === key); return lw || key; }
function closeGloss() { const g = $("gloss"); if (g) g.hidden = true; document.querySelectorAll(".wd.sel").forEach((x) => x.classList.remove("sel")); }
function openGloss(el) {
  const key = el.dataset.k, e = G && G.e[key]; if (!e) return;
  const surface = el.textContent.trim();
  let g = $("gloss");
  if (!g) { g = document.createElement("div"); g.id = "gloss"; g.className = "gloss"; document.body.appendChild(g); }
  document.querySelectorAll(".wd.sel").forEach((x) => x.classList.remove("sel")); el.classList.add("sel");
  const low = lowOf(surface);
  const baseWord = e.b || (key !== low && !key.includes(" ") ? key : null);
  g.innerHTML = `<div class="gl-top"><div><span class="gl-word">${esc(surface)}</span> <button class="btn teal small" id="glsay">🔊</button></div><button class="gl-x" id="glx" aria-label="关闭">✕</button></div>
    ${baseWord && baseWord !== low ? `<div class="note" style="margin-top:2px">原形 <b>${esc(baseWord)}</b> <span class="ipa">${esc(e.b ? "" : e.i || "")}</span></div>` : `<div class="ipa">${esc(e.i || "")}</div>`}
    <div class="row" style="margin-top:8px">${e.l ? `<span class="tag tag-yes">课程单词</span>` : ""}${S && ME && ME.role !== "coach" ? starBtn(glossWord(key)) : ""}</div>
    <div class="gl-m">${esc(e.m).replace(/\n/g, "<br>")}</div>
    ${e.x ? `<details style="margin-top:8px"><summary class="note" style="cursor:pointer">更多释义</summary><div class="gl-m note">${esc(e.x).replace(/\n/g, "<br>")}</div></details>` : ""}`;
  g.hidden = false;
  $("glx").onclick = closeGloss;
  $("glsay").onclick = () => say(surface);
  say(surface);
}
document.addEventListener("click", (ev) => {
  const w = ev.target.closest && ev.target.closest(".wd");
  if (w) { ev.stopPropagation(); openGloss(w); return; }
  const g = $("gloss");
  if (g && !g.hidden && !(ev.target.closest && ev.target.closest("#gloss"))) closeGloss();
});

async function loadContent() {
  const idx = await (await fetch("/content/index.json", { cache: "no-cache" })).json();
  WEEKS = await Promise.all(idx.weeks.map(async (w) => (await fetch("/content/" + w.file, { cache: "no-cache" })).json()));
  EPISODES = WEEKS.flatMap((w) => w.days.map((d) => ({ ...d, week: w.week })));
  try { G = await (await fetch("/content/glossary.json", { cache: "no-cache" })).json(); buildPhraseIndex(); } catch { G = null; }
  try { WI = await (await fetch("/content/wordinfo.json", { cache: "no-cache" })).json(); } catch { WI = {}; }
}
async function loadState() { S = await api("state?today=" + today()); S.settings = S.settings || {}; }

// ================= header / nav =================
function header() {
  const top = $("top");
  if (!ME) { top.innerHTML = `<div class="wrap"><h1>Ysa's English Trip</h1></div>`; return; }
  const navs = ME.role === "coach" ? [["coach", "学员"]] : [["home", "今天"], ["progress", "我的进度"]];
  let inner = `<div class="wrap"><div class="bar-top"><h1>Ysa's English Trip</h1><div class="nav">${navs.map(([k, t]) => `<button data-nav="${k}" class="${view === k ? "on" : ""}">${t}</button>`).join("")}<button data-nav="logout">退出</button></div></div>`;
  if (ME.role !== "coach" && S && view !== "lesson" && view !== "review") {
    const done = doneMap(); const next = nextEpisode();
    inner += `<div class="stats"><div class="stat"><b>${streak()}</b><span>🔥 连续天数</span></div><div class="stat"><b>${S.words.length}</b><span>📚 已学单词</span></div><div class="stat"><b>${dueList().length}</b><span>🔁 今天要复习</span></div></div>`;
    const wk = (next || EPISODES[EPISODES.length - 1] || {}).week || 1;
    const eps = EPISODES.filter((e) => e.week === wk);
    inner += `<div class="route" style="grid-template-columns:repeat(${eps.length || 7},minmax(0,1fr))">${eps.map((e) => { const d = done[epKey(e)]; const open = next && epKey(next) === epKey(e); return `<div class="stop ${d ? "done" : open ? "open" : ""}" ${d ? `data-replay="${epKey(e)}" title="重温" style="cursor:pointer"` : ""}><i>${d ? "✓" : e.id}</i><small>${e.emoji}</small></div>`; }).join("")}</div>`;
  }
  top.innerHTML = inner + "</div>";
  top.querySelectorAll("[data-nav]").forEach((b) => (b.onclick = () => nav(b.dataset.nav)));
  top.querySelectorAll("[data-replay]").forEach((el) => (el.onclick = () => { stopSpeech(); startLesson(EPISODES.find((e) => epKey(e) === el.dataset.replay)); }));
}
async function nav(k) {
  stopSpeech();
  if (k === "logout") { await api("logout", {}).catch(() => {}); ME = null; S = null; return showLogin(); }
  if (k === "home") return home();
  if (k === "progress") { await loadState().catch(() => {}); return progress(); }
  if (k === "coach") return coach();
}

// ================= login / register =================
function showLogin(mode = "login") {
  view = "login"; ME = null; header();
  app.innerHTML = `<div class="card" style="max-width:440px;margin:0 auto">
    <h2 style="font-size:28px">${mode === "login" ? "登录 Log in" : "注册 Sign up"}</h2>
    <form id="f">
      <label class="field"><span>用户名 Username</span><input id="u" autocomplete="username" autocapitalize="off" required></label>
      <label class="field"><span>密码 Password${mode === "register" ? "（至少 8 位）" : ""}</span><input id="p" type="password" autocomplete="${mode === "login" ? "current-password" : "new-password"}" required></label>
      ${mode === "register" ? `<label class="field"><span>邀请码 Invite code（问 Yuxuan 要）</span><input id="i" autocapitalize="off" required></label>` : ""}
      <div class="err" id="e"></div>
      <div class="row"><button class="btn" type="submit">${mode === "login" ? "登录" : "注册"}</button>
      <button class="btn ghost" type="button" id="sw">${mode === "login" ? "第一次来？注册" : "已有账号？登录"}</button></div>
    </form></div>`;
  anim("login-" + mode);
  $("sw").onclick = () => showLogin(mode === "login" ? "register" : "login");
  $("f").onsubmit = async (ev) => {
    ev.preventDefault(); $("e").textContent = "";
    try {
      const body = { username: $("u").value.trim(), password: $("p").value };
      if (mode === "register") body.invite = $("i").value.trim();
      const r = await api(mode, body); ME = r.user; await afterLogin();
    } catch (e) { $("e").textContent = e.message; }
  };
}
async function afterLogin() {
  if (ME.role === "coach") return coach();
  await loadState(); await flushQueue(); home();
}

// ================= home =================
function home() {
  view = "home"; header();
  const next = nextEpisode(); const due = dueList().length;
  const voices = TTS ? englishVoices().sort((a, b) => voiceScore(b) - voiceScore(a)) : [];
  const cur = pickVoice();
  const rate = S.settings.rate || 1;
  const allDone = !next && EPISODES.length;
  const res = getResume(); const resEp = res && EPISODES.find((e) => epKey(e) === res.key);
  app.innerHTML = `
   ${res ? `<div class="card resume"><div class="label">上次没学完 · ${new Date(res.at).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</div><div class="big">${resEp.emoji} ${esc(resEp.title)}</div><p>停在：<b>${STEPS[res.step][1]}</b>${["words", "story", "grammar", "shadow", "role"].includes(STEPS[res.step][0]) ? ` 第 ${res.sub + 1} 部分` : ""}</p><div class="row"><button class="btn" id="resgo">继续学习</button><button class="btn ghost" id="resnew">从头开始</button></div></div>` : ""}
   ${!TTS ? `<div class="card" style="border-color:var(--red)">🔇 现在的浏览器播放不了声音。请用 <b>Safari 或 Chrome</b> 打开这个网站。</div>` : ""}
   ${due ? `<div class="card"><div class="label">复习 Review · 大约 ${Math.max(1, Math.ceil(due / 4))} 分钟</div><div class="big">${due} 个单词快要忘啦</div><p class="note">按遗忘曲线安排：在你快忘记的时候复习，记得最牢。碎片时间就能做。</p><div class="row"><button class="btn teal" id="rev">开始复习</button></div></div>` : ""}
   ${next && !(res && res.key === epKey(next)) ? `<div class="card"><div class="label">Week ${next.week} · Episode ${next.id} · ${esc(next.place)} · 大约 25 分钟</div><div class="big">${next.emoji} ${esc(next.title)}</div><p>${esc(next.teaser)}</p><div class="row"><button class="btn" id="go">开始今天的故事</button></div></div>`
          : !next ? `<div class="card"><div class="label">全部完成</div><div class="big">🎉 目前的故事都学完了！</div><p>新的一周很快就来。每天记得复习，点上面的 ✓ 可以重温任何一集。</p></div>` : ""}
   ${next && !allDone ? `<p class="note" style="text-align:center;margin-top:-4px">建议每天一集，学得停不下来也可以继续 😄</p>` : ""}
   <div class="card"><div class="label">Settings 设置</div>
     ${TTS ? `<div class="row" style="margin-top:6px"><span class="toggle">英语声音</span><select id="vsel" style="width:auto;max-width:100%">${voices.map((v) => `<option value="${esc(v.name)}" ${cur && cur.name === v.name ? "selected" : ""}>${esc(v.name)} (${esc(v.lang)})</option>`).join("") || `<option>没有找到英语声音</option>`}</select><button class="btn ghost small" id="vtry">试听</button></div>
     <details style="margin-top:10px"><summary class="note" style="cursor:pointer">声音不自然？免费下载更好的声音</summary><div class="note" style="margin-top:6px">Mac：系统设置 → 辅助功能 → 朗读内容 → 系统声音 → 管理声音，下载 English (US) 里的 <b>Ava (Premium)</b> 或 <b>Samantha (Enhanced)</b>。<br>iPhone：设置 → 辅助功能 → 朗读内容 → 声音 → 英语，下载同样的声音。下载后刷新网页，在上面选它。</div></details>` : ""}
     <div class="row"><span class="toggle">朗读速度</span>${[[0.8, "慢"], [1, "正常"], [1.15, "快"]].map(([r, t]) => `<button class="btn small ${rate === r ? "teal" : "ghost"}" data-rate="${r}">${t}</button>`).join("")}</div>
     <details style="margin-top:12px"><summary class="note" style="cursor:pointer">从离线版（Ysa-English-Trip.html）导入进度</summary>
       <p class="note">在离线版首页点"导出进度"，复制那段文字，粘贴到这里。</p><textarea id="imp" rows="4" placeholder='{"words":{...}}'></textarea>
       <div class="row"><button class="btn small teal" id="impgo">导入</button><span class="note" id="impmsg"></span></div></details>
   </div>`;
  anim("home");
  const g = $("go"); if (g) g.onclick = () => startLesson(next);
  if (res) { $("resgo").onclick = () => resumeLesson(res); $("resnew").onclick = () => { clearResume(); startLesson(resEp); }; }
  const r = $("rev"); if (r) r.onclick = () => startReview();
  const setSettings = (patch) => { S.settings = { ...S.settings, ...patch }; send("settings", { data: S.settings }); };
  const vs = $("vsel"); if (vs) vs.onchange = () => { setSettings({ voice: vs.value }); say("Hi Ysa! Flight MU541 now leaves from Gate 23."); };
  const vt = $("vtry"); if (vt) vt.onclick = () => say("Hi Ysa! Flight MU541 now leaves from Gate 23.");
  app.querySelectorAll("[data-rate]").forEach((b) => (b.onclick = () => { setSettings({ rate: +b.dataset.rate }); home(); say("This is how fast I will speak."); }));
  $("impgo").onclick = async () => {
    const m = $("impmsg");
    try { const state = JSON.parse($("imp").value); const res = await api("import", { today: today(), state }); m.textContent = `导入成功：${res.words} 个单词 ✓`; await loadState(); setTimeout(home, 900); }
    catch (e) { m.textContent = e instanceof SyntaxError ? "格式不对，请完整复制导出的文字" : e.message; }
  };
}

// ================= lesson =================
const STEPS = [["words", "单词"], ["check", "小测"], ["story", "故事"], ["grammar", "语法"], ["shadow", "跟读"], ["role", "对话"], ["finish", "完成"]];
let L = null;
function startLesson(ep) { stopSpeech(); lastPct = 0; L = { ep, step: 0, sub: 0, score: { quiz: 0, story: 0, grammar: 0 }, mistakes: [], marks: {}, speaking: { shadow: {}, role: {}, scores: [] }, saved: false }; lesson(); }

// ---- resume: the lesson is saved at every step, on this device and on the server ----
const RKEY = () => "ysaTrip.resume." + (ME ? ME.id : "x");
let resumeTimer = null;
function snapshot() {
  if (!L || STEPS[L.step][0] === "finish") return null;
  return { key: epKey(L.ep), step: L.step, sub: L.sub, score: L.score, mistakes: L.mistakes, speaking: L.speaking,
           order: L.order ? L.order.map((w) => w.w) : null, marks: L.marks, zh: !!L.zh, at: Date.now() };
}
function saveResume(now) {
  const snap = snapshot(); if (!snap) return;
  try { localStorage.setItem(RKEY(), JSON.stringify(snap)); } catch {}
  S.settings.resume = snap;
  clearTimeout(resumeTimer);
  const push = () => { try { fetch("/api/settings", { method: "POST", credentials: "same-origin", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ data: S.settings }) }).catch(() => {}); } catch {} };
  if (now) push(); else resumeTimer = setTimeout(push, 1200);
}
function clearResume() {
  try { localStorage.removeItem(RKEY()); } catch {}
  if (S.settings.resume) { delete S.settings.resume; send("settings", { data: S.settings }); }
}
function getResume() {
  let local = null; try { local = JSON.parse(localStorage.getItem(RKEY()) || "null"); } catch {}
  const server = S.settings.resume || null;
  const best = [local, server].filter(Boolean).sort((a, b) => b.at - a.at)[0];
  if (!best || !EPISODES.some((e) => epKey(e) === best.key)) return null;
  return best;
}
function resumeLesson(r) {
  const ep = EPISODES.find((e) => epKey(e) === r.key); stopSpeech();
  L = { ep, step: r.step, sub: r.sub, score: r.score || { quiz: 0, story: 0, grammar: 0 }, mistakes: r.mistakes || [],
        speaking: Object.assign({ shadow: {}, role: {}, scores: [] }, r.speaking || {}), marks: r.marks || {}, saved: false, zh: r.zh,
        order: r.order ? r.order.map((w) => ep.words.find((x) => x.w === w)).filter(Boolean) : null };
  if (L.order && !L.order.length) L.order = null;
  lesson();
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && view === "lesson") saveResume(true); });
window.addEventListener("pagehide", () => { if (view === "lesson") saveResume(true); });
// Quick check: five different kinds of question, so it isn't just "word → 中文" every time.
const DISTRACTORS = ["is", "was", "were", "are", "have", "has", "been", "to", "the", "will", "would", "did", "does", "being", "for", "than", "more", "at", "by", "of", "had", "do"];
const QUIZ_TYPES = ["meaning", "listen", "english", "blank", "blank"];
// The word's example sentence with the word taken out, e.g. "Our flight was ____ by two hours."
function blankOut(w) {
  const parts = w.w.split(" ").map((p) => { const stem = p.length > 4 && /[ey]$/.test(p) ? p.slice(0, -1) : p; return stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[a-z]*"; });
  const re = new RegExp("\\b" + parts.join("\\s+") + "\\b", "i");
  if (!re.test(w.ex)) return null;
  return w.ex.replace(re, "____");
}
function mcHTML(o) { return shuffle(o.map((t, j) => ({ t, j }))).map((x) => `<button class="opt" data-j="${x.j}">${esc(x.t)}</button>`).join(""); }
function wireMC(box, opts, onDone) {
  box.querySelectorAll(".opt").forEach((b) => (b.onclick = () => {
    if (box.dataset.done) return; box.dataset.done = 1;
    const ok = b.dataset.j === "0"; b.classList.add(ok ? "right" : "wrong");
    if (!ok) box.querySelector('[data-j="0"]').classList.add("right");
    onDone(ok, opts[+b.dataset.j]);
  }));
}
function addMistake(kind, prompt, answer, correct) { L.mistakes.push({ kind, prompt, answer, correct }); }
let lastPct = 0;
function animateBar() { const b = $("pbar"); if (!b) return; const to = +b.dataset.to; b.style.width = to + "%"; lastPct = to; }
function frame(inner) {
  const pct = Math.round((L.step / (STEPS.length - 1)) * 100);
  return `<div class="row" style="margin-top:0;justify-content:space-between"><button class="btn ghost small" id="exit">← 回主页</button><span class="label">${L.ep.emoji} ${esc(L.ep.title)}</span></div>
   <div class="steps" style="margin-top:12px">${STEPS.map((s, i) => `<span class="${i === L.step ? "on" : ""}">${i < L.step ? "✓" : ""}${s[1]}</span>`).join("<span>›</span>")}</div>
   <div class="bar"><div id="pbar" data-to="${pct}" style="width:${lastPct}%"></div></div>${inner}`;
}
// Result of the AI check on a typed role-play answer.
function roleVerdictHTML() {
  const r = L.res; if (!r) return "";
  if (!r.verdict) return `<p class="note" style="margin-top:8px">${r.err ? esc(r.err) + " · " : ""}AI 老师暂时检查不了，和下面的参考答案对比一下吧。</p>`;
  const head = { good: "✅ 很好！", ok: "👍 意思对了，可以更好", fix: "✏️ 有小错误，看看怎么改" }[r.verdict];
  const changed = r.corrected && r.corrected.trim().toLowerCase().replace(/[.!?]$/, "") !== L.typed.trim().toLowerCase().replace(/[.!?]$/, "");
  return `<div class="verdict v-${r.verdict}"><b>${head}</b>${changed ? `<div style="margin-top:6px">改一改：<span class="fixed-ans" data-sayw="${esc(r.corrected)}">${esc(r.corrected)} 🔊</span></div>` : ""}${r.tip ? `<div class="note" style="margin-top:4px">${esc(r.tip)}</div>` : ""}</div>`;
}
function nextStep() { L.step++; L.sub = 0; lesson(); }
function lesson() {
  view = "lesson"; header(); const d = L.ep; const k = STEPS[L.step][0]; let h = "";
  if (k === "words") {
    const w = d.words[L.sub];
    h = `<div class="card"><div class="label">${d.review ? "Review word 本周复习词" : "New word"} ${L.sub + 1}/${d.words.length} · 点句子可以听</div>
     <div class="row" style="margin-top:6px"><span class="word">${esc(w.w)}</span><button class="btn teal small" id="hear">🔊</button>${starBtn(w.w)}</div>
     <div class="ipa">${esc(w.ipa)} · ${esc(w.pos)}</div>
     ${L.reveal ? `<div class="zh">${esc(w.zh)}</div><div class="ex" id="exs"><div>${esc(w.ex)}</div><div class="zhs">${esc(w.exzh)}</div></div>
       ${wordInfoHTML(w.w)}
       <div class="actbar"><div class="label">刚才你认识这个词吗？</div>
       <div class="row" style="margin-top:6px"><button class="btn mark-no ${L.marks[w.w] === false ? "on" : ""}" data-mark="0">😕 不认识</button><button class="btn mark-yes ${L.marks[w.w] === true ? "on" : ""}" data-mark="1">✅ 认识</button></div></div>`
       : `<div class="hidden-ans" id="rv">先猜猜什么意思，再点这里看答案</div>`}</div>`;
  }
  if (k === "check") {
    if (!L.order) { L.order = shuffle(d.words).slice(0, 5); }
    const w = L.order[L.sub]; const others = shuffle(d.words.filter((x) => x !== w)).slice(0, 3);
    let type = QUIZ_TYPES[L.sub % QUIZ_TYPES.length];
    const blank = type === "blank" ? blankOut(w) : null;
    if (type === "blank" && !blank) type = "english";
    L.qtype = type; L.qprompt = w.w;
    let head = "";
    if (type === "meaning") { L.opts = [w.zh, ...others.map((x) => x.zh)]; head = `<div class="label">选出意思</div><div class="big">${esc(w.w)}</div>`; }
    if (type === "listen") { L.opts = [w.zh, ...others.map((x) => x.zh)]; head = `<div class="label">听音选意思（不看单词）</div><div class="row" style="margin-top:8px"><button class="btn teal" id="qsay">🔊 再听一次</button></div>`; L.qprompt = "（听力）" + w.w; }
    if (type === "english") { L.opts = [w.w, ...others.map((x) => x.w)]; head = `<div class="label">选出对应的英文</div><div class="big">${esc(w.zh)}</div>`; L.qprompt = w.zh; }
    if (type === "blank") { L.opts = [w.w, ...others.map((x) => x.w)]; head = `<div class="label">选词填空（可能需要变形）</div><div class="big" style="font-size:22px;line-height:1.5">${esc(blank)}</div>`; L.qprompt = blank; }
    h = `<div class="card"><div class="label">Quick check ${L.sub + 1}/${L.order.length}</div>${head}
     <div class="opts" id="mc">${mcHTML(L.opts)}</div><div id="fb"></div><div class="row"><button class="btn" id="nx" disabled>下一题</button></div></div>`;
  }
  if (k === "story") {
    const c = d.story[L.sub];
    h = `<div class="card"><div class="label">Story · part ${L.sub + 1}/${d.story.length} · ▶ 听整句 · 点单词看意思</div>
     <div class="row" style="margin-top:6px"><button class="btn teal small" id="all">▶ 听这一段</button><button class="btn ghost small" id="tzh">${L.zh ? "隐藏中文" : "显示中文"}</button></div>
     ${G ? `<p class="note" style="margin:10px 0 0"><span class="lg lw">红线</span> 课程单词 · <span class="lg hl">虚线</span> 可能不认识的词 · 其他单词也可以点</p>` : ""}
     <div style="margin-top:12px">${c.lines.map((l, i) => `<div class="line" data-i="${i}"><button class="say1" data-say1="${i}" aria-label="听这句">▶</button><div><div class="t">${rich(l[0])}</div>${L.zh ? `<div class="c">${esc(l[1])}</div>` : ""}</div></div>`).join("")}</div>
     <div style="margin-top:18px;font-weight:700;font-size:19px">${esc(c.q.q)}</div>
     <div class="opts" id="mc">${mcHTML(c.q.o)}</div><div id="fb"></div>
     <div class="row"><button class="btn" id="nx" disabled>${L.sub < d.story.length - 1 ? "继续故事" : "去语法"}</button></div></div>`;
  }
  if (k === "grammar") {
    const g = d.grammar; const e = g.ex[L.sub]; let body = "";
    if (e.type === "mc") body = `<div style="font-size:20px;font-weight:700;margin-top:14px">${esc(e.q)}</div><div class="opts" id="mc">${mcHTML(e.o)}</div>`;
    else {
      if (!L.toks) {
        const ans = e.ans.split(" "); const have = new Set(ans.map((x) => x.toLowerCase()));
        const extra = shuffle(DISTRACTORS.filter((x) => !have.has(x))).slice(0, 2);
        L.toks = shuffle([...ans.map((t, i) => ({ t, i })), ...extra.map((t, i) => ({ t, i: 1000 + i, x: 1 }))]); L.built = [];
      }
      body = `<div style="margin-top:14px">用单词拼出这句话：<b>${esc(e.zh)}</b></div><div class="note">注意：有 2 个词是多余的</div>
       <div class="build">${L.built.map((t, i) => `<button class="tok" data-b="${i}">${esc(t.t)}</button>`).join("")}</div>
       <div class="pool">${L.toks.filter((t) => !L.built.includes(t)).map((t) => `<button class="tok" data-p="${t.i}">${esc(t.t)}</button>`).join("")}</div>
       <div class="row"><button class="btn teal small" id="chk" ${L.built.length === e.ans.split(" ").length && !L.checked ? "" : "disabled"}>检查</button></div>`;
    }
    h = `<div class="card"><div class="label">Grammar · ${L.sub + 1}/${g.ex.length}</div><h2 style="font-size:26px;margin-top:6px">${esc(g.title)}</h2>
     ${L.sub === 0 ? `<div class="gram"><p style="margin:0 0 8px">${g.en}</p>${g.form.map((f) => `<div>${f}</div>`).join("")}${L.gzh ? `<p class="note" style="margin:8px 0 0">${esc(g.zh)}</p>` : `<button class="btn ghost small" id="gzh" style="margin-top:8px">中文解释</button>`}</div>` : ""}
     ${body}<div id="fb"></div><div class="row"><button class="btn" id="nx" disabled>${L.sub < g.ex.length - 1 ? "下一题" : "去跟读"}</button></div></div>`;
  }
  if (k === "shadow") {
    const s = d.shadow[L.sub];
    h = `<div class="card"><div class="label">Shadowing 跟读 · ${L.sub + 1}/${d.shadow.length}</div>
     <p class="note">听一遍 → 大声跟着说 2–3 遍，模仿语调和停顿。然后点"测发音"读一遍，看看得分，还可以听自己的录音。</p>
     <div class="line" id="sl" style="display:block;font-size:22px;font-weight:700;padding:16px;background:var(--tealbg)">${rich(s)}</div>
     <div class="row"><button class="btn teal" id="hear">▶ 听</button><button class="btn" id="pron">🎯 测发音</button><button class="btn ghost" id="mine" hidden>▶ 听我的</button></div>
     <p class="note" id="recmsg"></p><div id="pronout"></div>
     <div class="label" style="margin-top:14px">跟读感觉如何？</div>
     <div class="row" style="margin-top:6px">${[["easy", "轻松"], ["ok", "还行"], ["hard", "有点难"]].map(([k2, t]) => `<button class="btn ghost small" data-sr="${k2}">${t}</button>`).join("")}</div></div>`;
  }
  if (k === "role") {
    const r = d.role; const t = r.turns[L.sub];
    h = `<div class="card"><div class="label">Role-play 情景对话 · ${L.sub + 1}/${r.turns.length}</div><p class="note" style="margin:4px 0 12px">${esc(r.scene)}</p>
     <div class="agent" id="ag"><button class="say1" id="agsay" aria-label="听">▶</button> 🧑‍✈️ ${rich(t.agent)}</div>
     <div class="intent"><div class="label">你要说 Your turn</div><div style="font-weight:700">${esc(t.intent)}</div>${L.reveal ? "" : `<div class="note">用英语打出你会怎么说，AI 老师会帮你检查。不会也没关系，点"我不会"看参考答案。</div>`}</div>
     ${!L.reveal ? `<textarea id="ans" class="ans" rows="3" placeholder="Type your answer in English…" autocapitalize="sentences" autocomplete="off" autocorrect="off" spellcheck="false">${esc(L.typed || "")}</textarea>
       <div class="row" style="margin-top:10px"><button class="btn" id="sub">提交</button><button class="btn ghost" id="idk">🤷 我不会</button><span class="note" id="chk"></span></div>`
      : `${L.typed ? `<div class="mine-ans"><div class="label">你写的</div>${esc(L.typed)}</div>${roleVerdictHTML()}` : ""}
       <div class="label" style="margin-top:14px">参考答案（也可以这样说）</div>
       <div class="me" id="md">🙋‍♀️ ${rich(t.model)}</div><div class="row"><button class="btn teal small" id="hm">▶ 听参考答案</button><button class="btn small" id="pron">🎯 跟读测发音</button><button class="btn ghost small" id="mine" hidden>▶ 听我的</button></div><div id="pronout"></div>
       <div class="actbar"><div class="row" style="margin-top:0"><button class="btn" id="nxr">${L.sub < r.turns.length - 1 ? "下一句 →" : "完成对话 →"}</button></div></div>`}</div>`;
  }
  if (k === "finish") {
    if (!L.saved) {
      L.saved = true;
      const sc = L.score;
      send("lesson", { today: today(), week: d.week, day_id: d.id, scores: { quiz: sc.quiz, quiz_n: 5, story: sc.story, story_n: d.story.length, grammar: sc.grammar, grammar_n: d.grammar.ex.length }, speaking: L.speaking, words: d.words.map((w) => w.w), marks: L.marks, mistakes: L.mistakes });
      // update local copy right away so the header is correct even before reloading
      S.lessons.push({ week: d.week, day_id: d.id, quiz: sc.quiz, story: sc.story, grammar: sc.grammar, day: today() });
      const have = new Set(S.words.map((w) => w.word));
      d.words.forEach((w) => {
        const k = L.marks[w.w]; const kn = k === undefined ? null : k ? 1 : 0;
        if (!have.has(w.w)) S.words.push({ word: w.w, stage: kn === 1 ? 1 : 0, due: addDays(today(), kn === 1 ? 2 : 1), first_learned: today(), lapses: 0, known: kn });
        else { const x = S.words.find((v) => v.word === w.w); if (x) { x.source = "lesson"; if (kn !== null) x.known = kn; } }
      });
      if (!S.studyDays.some((x) => x.day === today())) S.studyDays.push({ day: today(), lessons: 1, reviews: 0 });
      setTimeout(confetti, 350);
      L.mistakes.forEach((m) => S.mistakes.unshift({ ...m, id: null, week: d.week, day_id: d.id, day: today(), fixed: 0 }));
      header();
    }
    const sc = L.score; const lastOfWeek = !EPISODES.some((e) => e.week === d.week && e.id > d.id);
    const fb = (S.feedback || {})[d.week] || {};
    h = `<div class="card" style="text-align:center"><div class="stamp">${d.emoji}<br>DAY ${d.id}<br>DONE</div>
     <h2 style="font-size:30px;margin-top:8px">Episode complete!</h2>
     <p>小测 ${sc.quiz}/5 · 故事题 ${sc.story}/${d.story.length} · 语法 ${sc.grammar}/${d.grammar.ex.length}${L.speaking.scores && L.speaking.scores.length ? ` · 发音平均 ${Math.round(L.speaking.scores.reduce((a, b) => a + b.score, 0) / L.speaking.scores.length)} 分` : ""}</p>
     <p class="note">${L.mistakes.length ? `这一集有 ${L.mistakes.length} 道错题，已经放进"我的进度 → 错题本"。` : "全对！👏"} ${d.review ? "这周的单词会继续按遗忘曲线复习。" : `新学的 ${d.words.length} 个单词明天开始复习。`}${Object.values(L.marks).some((v) => v === false) ? ` 不认识的 ${Object.values(L.marks).filter((v) => v === false).length} 个已标记在"我的进度 → 单词 → 不认识"里。` : ""}</p>
     <div class="gram" style="text-align:left">${lastOfWeek ? "🏁" : "🔒"} ${esc(d.next)}</div>
     ${lastOfWeek ? `<h3 style="margin-top:22px;font-size:22px">最后，花 30 秒告诉 Yuxuan 你的感受：</h3>${FEEDBACK.map(([k2, q, o]) => `<div style="margin-top:14px;text-align:left"><div style="font-weight:700">${q}</div><div class="row" style="margin-top:6px">${o.map((t) => `<button class="btn small ${fb[k2] === t ? "teal" : "ghost"}" data-fb="${k2}" data-v="${esc(t)}">${esc(t)}</button>`).join("")}</div></div>`).join("")}<p class="note" id="fbmsg"></p>` : ""}
     <div class="row" style="justify-content:center"><button class="btn" id="home">回主页</button></div></div>`;
  }
  render(frame(h), "lesson-" + L.step + "-" + L.sub); animateBar();
  if (k !== "finish") saveResume(); else clearResume();
  $("exit").onclick = () => { stopSpeech(); home(); };
  wireLesson(k);
}
const FEEDBACK = [["level", "难度感觉？", ["太简单", "刚刚好", "有点难", "太难"]], ["time", "每集大概花了多久？", ["少于15分钟", "15–30分钟", "30–45分钟", "超过45分钟"]], ["best", "最喜欢哪个部分？", ["单词", "故事", "语法", "跟读", "对话"]], ["worst", "最无聊的是哪个部分？", ["单词", "故事", "语法", "跟读", "对话", "都还好"]]];

function wireLesson(k) {
  const d = L.ep, nx = $("nx");
  if (k === "words") {
    const w = d.words[L.sub]; $("hear").onclick = () => say(w.w);
    if ($("rv")) $("rv").onclick = () => { L.reveal = true; lesson(); say(w.ex, $("exs")); };
    if ($("exs")) $("exs").onclick = (e) => say(w.ex, e.currentTarget);
    if (L.sub === 0 && !L.reveal && !L.heard) { L.heard = 1; say(w.w); }
    app.querySelectorAll("[data-mark]").forEach((b) => (b.onclick = () => {
      L.marks[w.w] = b.dataset.mark === "1";
      L.reveal = false; L.heard = 0;
      if (L.sub < d.words.length - 1) { L.sub++; lesson(); say(d.words[L.sub].w); } else nextStep();
    }));
  }
  if (k === "check") {
    const w = L.order[L.sub];
    if (L.qtype === "meaning" || L.qtype === "listen") say(w.w);
    if ($("qsay")) $("qsay").onclick = () => say(w.w);
    wireMC($("mc"), L.opts, (ok, chosen) => {
      const right = L.qtype === "english" || L.qtype === "blank" ? w.w : w.zh;
      if (ok) L.score.quiz++; else addMistake("quiz", L.qprompt, chosen, right);
      $("fb").innerHTML = `<div class="feedback ${ok ? "ok" : "no"}">${ok ? "对了！" : "再记一下："} ${esc(w.w)} = ${esc(w.zh)}</div>${L.qtype === "blank" ? `<div class="note">${esc(w.ex)}<br>${esc(w.exzh)}</div>` : ""}`;
      nx.disabled = false;
      if (L.qtype === "blank") say(w.ex); else if (L.qtype === "english") say(w.w);
    });
    nx.onclick = () => { if (L.sub < L.order.length - 1) { L.sub++; lesson(); } else { L.order = null; nextStep(); } };
  }
  if (k === "story") {
    const c = d.story[L.sub];
    app.querySelectorAll("[data-say1]").forEach((b) => (b.onclick = () => { const i = +b.dataset.say1; say(c.lines[i][0], app.querySelector(`.line[data-i="${i}"]`)); }));
    $("tzh").onclick = () => { L.zh = !L.zh; lesson(); };
    $("all").onclick = () => {
      if (!TTS) return noAudio(); stopSpeech();
      c.lines.forEach((l, i) => { const u = utter(l[0]); const el = app.querySelector(`.line[data-i="${i}"]`); u.onstart = () => { document.querySelectorAll(".speaking").forEach((x) => x.classList.remove("speaking")); el.classList.add("speaking"); }; u.onend = () => el.classList.remove("speaking"); try { speechSynthesis.speak(u); } catch {} });
    };
    wireMC($("mc"), c.q.o, (ok, chosen) => {
      if (ok) L.score.story++; else addMistake("story", c.q.q, chosen, c.q.o[0]);
      $("fb").innerHTML = `<div class="feedback ${ok ? "ok" : "no"}">${ok ? "Correct! 👏" : "Not quite — 再看看上面的句子"}</div>`; nx.disabled = false;
    });
    nx.onclick = () => { stopSpeech(); if (L.sub < d.story.length - 1) { L.sub++; lesson(); } else nextStep(); };
  }
  if (k === "grammar") {
    const e = d.grammar.ex[L.sub];
    if ($("gzh")) $("gzh").onclick = () => { L.gzh = true; lesson(); };
    const finish = (ok, chosen) => {
      const right = e.type === "mc" ? e.o[0] : e.ans.replace(/ ([.,?!])/g, "$1");
      if (ok) L.score.grammar++; else if (chosen !== undefined) addMistake("grammar", e.type === "mc" ? e.q : e.zh, chosen, right);
      $("fb").innerHTML = `<div class="feedback ${ok ? "ok" : "no"}">${ok ? "Nice! ✓" : "正确答案：" + esc(right)}</div>`; nx.disabled = false;
      if (e.type === "build") say(e.ans);
    };
    if (e.type === "mc") wireMC($("mc"), e.o, finish);
    else {
      app.querySelectorAll("[data-p]").forEach((b) => (b.onclick = () => { if (L.checked) return; L.built.push(L.toks.find((t) => t.i === +b.dataset.p)); lesson(); }));
      app.querySelectorAll("[data-b]").forEach((b) => (b.onclick = () => { if (L.checked) return; L.built.splice(+b.dataset.b, 1); lesson(); }));
      if (L.checked) finish(L.checked === "y");
      $("chk").onclick = () => {
        const mine = L.built.map((t) => t.t).join(" "); const ok = mine === e.ans; L.checked = ok ? "y" : "n"; $("chk").disabled = true;
        finish(ok, mine.replace(/ ([.,?!])/g, "$1"));
      };
    }
    nx.onclick = () => { L.toks = null; L.built = null; L.checked = null; if (L.sub < d.grammar.ex.length - 1) { L.sub++; lesson(); } else nextStep(); };
  }
  if (k === "shadow") {
    const s = d.shadow[L.sub]; $("hear").onclick = () => say(s, $("sl")); 
    if (!L.heard) { L.heard = 1; say(s, $("sl")); }
    wirePron(s, false, (sc) => { const a = L.speaking.scores; const ex = a.find((x) => x.t === s); if (ex) ex.score = Math.max(ex.score, sc); else a.push({ t: s, score: sc, kind: "shadow" }); saveResume(); });
    app.querySelectorAll("[data-sr]").forEach((b) => (b.onclick = () => { const r = L.speaking.shadow; r[b.dataset.sr] = (r[b.dataset.sr] || 0) + 1; L.heard = 0; if (L.sub < d.shadow.length - 1) { L.sub++; lesson(); } else nextStep(); }));
  }
  if (k === "role") {
    const t = d.role.turns[L.sub]; $("agsay").onclick = () => say(t.agent, $("ag"));
    if (!L.reveal && !L.heard) { L.heard = 1; say(t.agent, $("ag")); }
    const rec = (k2) => { const r = L.speaking.role; r[k2] = (r[k2] || 0) + 1; };
    const prompt = `${t.agent} → 你要说：${t.intent}`;
    if ($("ans")) $("ans").oninput = (e) => { L.typed = e.target.value; };
    if ($("idk")) $("idk").onclick = () => {
      L.typed = ""; L.res = null; L.reveal = true; rec("idk");
      addMistake("role", prompt, null, t.model); lesson(); say(t.model, $("md"));
    };
    if ($("sub")) $("sub").onclick = async () => {
      const v = $("ans").value.trim();
      if (!v) { toast("先用英语写一句，或者点「我不会」"); $("ans").focus(); return; }
      L.typed = v; $("sub").disabled = $("idk").disabled = true; $("chk").textContent = "AI 老师在看…";
      try { L.res = await api("check", { scene: d.role.scene, agent: t.agent, intent: t.intent, model: t.model, answer: v }); }
      catch (e) { L.res = { verdict: null, err: e.status === 501 ? "" : e.message }; }
      const vd = L.res.verdict; rec(vd || "unchecked");
      if (vd === "fix") addMistake("role", prompt, v, L.res.corrected || t.model);
      L.reveal = true; if (view === "lesson" && STEPS[L.step][0] === "role") lesson();
    };
    if ($("nxr")) $("nxr").onclick = () => { L.reveal = false; L.typed = ""; L.res = null; L.heard = 0; if (L.sub < d.role.turns.length - 1) { L.sub++; lesson(); } else nextStep(); };
    if ($("hm")) $("hm").onclick = () => say(t.model, $("md"));
    if ($("pron")) wirePron(t.model, true, (sc) => { const a = L.speaking.scores; const ex = a.find((x) => x.t === t.model); if (ex) ex.score = Math.max(ex.score, sc); else a.push({ t: t.model, score: sc, kind: "role" }); saveResume(); });
  }
  if (k === "finish") {
    $("home").onclick = async () => { await loadState().catch(() => {}); home(); };
    app.querySelectorAll("[data-fb]").forEach((b) => (b.onclick = async () => {
      S.feedback = S.feedback || {}; const f = (S.feedback[d.week] = { ...(S.feedback[d.week] || {}), [b.dataset.fb]: b.dataset.v });
      app.querySelectorAll(`[data-fb="${b.dataset.fb}"]`).forEach((o) => { o.classList.toggle("teal", o === b); o.classList.toggle("ghost", o !== b); });
      if (await send("feedback", { week: d.week, data: f })) $("fbmsg").textContent = "已发送给 Yuxuan ✓";
    }));
  }
}
// ---- pronunciation check: browser speech recognition (Safari uses Apple's Siri engine) ----
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const NUM = { zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10" };
function normWords(t) {
  return speechText(t).toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter(Boolean).map((w) => NUM[w] || w)
    .flatMap((w) => (/^\d+$/.test(w) && w.length > 1 ? w.split("") : [w]));
}
// Longest common subsequence: which target words were said, in order.
function matchWords(target, heard) {
  const n = target.length, m = heard.length, dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = target[i] === heard[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const hit = new Array(n).fill(false); let i = 0, j = 0;
  while (i < n && j < m) { if (target[i] === heard[j]) { hit[i] = true; i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++; }
  return hit;
}
function pronHTML(target, heardText, hit, score, isRole) {
  const words = target.split(/\s+/).filter(Boolean);
  let k = 0;
  const shown = words.map((w) => { const parts = normWords(w); const ok = parts.every(() => hit[k++]); return `<span class="${ok ? "hit" : "miss"}">${esc(w)}</span>`; }).join(" ");
  const label = score >= 90 ? "太棒了！🎉" : score >= 70 ? "不错！再练练红色的词 👍" : score >= 40 ? "继续加油，跟着读一遍再试 💪" : "没太听清，靠近一点再试试 🎧";
  return `<div class="pron"><div class="pron-score"><b>${score}</b><span>${isRole ? "和参考答案的相似度" : "发音得分"}</span></div>
    <div><div class="pron-words">${shown}</div><div class="note">系统听到的：「${esc(heardText || "（没有听到）")}」</div><div style="font-weight:700;margin-top:4px">${label}</div></div></div>`;
}
let activeRec = null, myURL = null;
// Score a transcript against the target sentence and show the result.
function showScore(target, heard, isRole, out, onScore) {
  const tw = normWords(target);
  let best = { score: -1 };
  (Array.isArray(heard) ? heard : [heard]).forEach((a) => {
    const hit = matchWords(tw, normWords(a || ""));
    const sc = Math.round((hit.filter(Boolean).length / Math.max(1, tw.length)) * 100);
    if (sc > best.score) best = { score: sc, hit, text: a };
  });
  out.innerHTML = pronHTML(target, best.text, best.hit, best.score, isRole);
  onScore(best.score);
}
// Main method: record the voice, send it to our server, which transcribes it (Cloudflare Workers AI, Whisper).
// Works on iPhone Safari, Mac and Chrome alike. If the server can't transcribe, fall back to the browser's own recognition.
function wirePron(target, isRole, onScore) {
  const btn = $("pron"), out = $("pronout"), mine = $("mine");
  if (!btn) return;
  const canRecord = !!(navigator.mediaDevices && window.MediaRecorder);
  if (!canRecord && !SR) { btn.hidden = true; return; }
  if (mine && myURL && mine.dataset.t === target) { mine.hidden = false; mine.onclick = () => { try { new Audio(myURL).play(); } catch {} }; }
  const idle = () => { activeRec = null; btn.disabled = false; btn.textContent = "🎯 测发音"; btn.classList.remove("listening"); };
  btn.onclick = async () => {
    if (activeRec) { try { activeRec.stop(); } catch {} return; }
    if (!canRecord || S.settings.pronFallback) return browserPron(target, isRole, onScore, btn, out, idle);
    stopSpeech();
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { out.innerHTML = `<div class="note err">需要麦克风权限：请在浏览器设置里允许这个网站使用麦克风，再刷新网页。</div>`; return; }
    const chunks = []; const rec = new MediaRecorder(stream); activeRec = rec;
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const timer = setTimeout(() => { try { rec.stop(); } catch {} }, 12000);
    rec.onstop = async () => {
      clearTimeout(timer); stream.getTracks().forEach((t) => t.stop());
      activeRec = null; btn.classList.remove("listening"); btn.textContent = "识别中…"; btn.disabled = true;
      const blob = new Blob(chunks, { type: rec.mimeType || "audio/mp4" });
      if (myURL) URL.revokeObjectURL(myURL); myURL = URL.createObjectURL(blob);
      if (mine) { mine.hidden = false; mine.dataset.t = target; mine.onclick = () => { try { new Audio(myURL).play(); } catch {} }; }
      if (blob.size < 2000) { idle(); out.innerHTML = `<div class="note">没有录到声音，按住手机靠近一点，再试一次。</div>`; return; }
      try {
        const r = await fetch("/api/transcribe", { method: "POST", credentials: "same-origin", headers: { "content-type": blob.type || "application/octet-stream" }, body: blob });
        const data = await r.json().catch(() => ({}));
        if (r.status === 501) { S.settings.pronFallback = true; idle(); out.innerHTML = `<div class="note">服务器的语音识别还没开通，改用浏览器自带的识别。再点一次"测发音"。</div>`; return; }
        if (!r.ok) throw new Error(data.error || "识别失败");
        idle(); showScore(target, data.text, isRole, out, onScore);
      } catch (e) { idle(); out.innerHTML = `<div class="note err">${esc(e.message || "识别失败")}，请再试一次。</div>`; }
    };
    out.innerHTML = `<div class="note">🎙 录音中… 读完这句话后点"说完了"。</div>`;
    rec.start(); btn.textContent = "⏹ 说完了"; btn.classList.add("listening");
  };
}
// Fallback: the browser's built-in speech recognition (Safari uses Siri's engine).
function browserPron(target, isRole, onScore, btn, out, idle) {
  if (!SR) { out.innerHTML = `<div class="note err">这个浏览器不支持语音识别。</div>`; return; }
  stopSpeech();
  setTimeout(() => {   // give iPhone a moment to release the speaker before listening
    const rec = new SR(); activeRec = rec; let got = false;
    rec.lang = "en-US"; rec.interimResults = false; rec.maxAlternatives = 3; rec.continuous = false;
    const timer = setTimeout(() => { try { rec.stop(); } catch {} }, 9000);
    rec.onresult = (e) => { got = true; showScore(target, Array.from(e.results[0] || []).map((a) => a.transcript), isRole, out, onScore); };
    rec.onerror = (e) => {
      const msg = { "not-allowed": "需要麦克风权限：请在浏览器里允许使用麦克风。", "service-not-allowed": "语音识别没有打开。苹果设备请在 设置 → Siri 里打开 Siri，再刷新网页。", "no-speech": "没有听到声音，靠近麦克风再试一次。", aborted: "识别被打断了，等声音播放完再点一次。" }[e.error] || "语音识别出错了：" + e.error;
      out.innerHTML = `<div class="note err">${esc(msg)}</div>`;
    };
    rec.onend = () => { clearTimeout(timer); idle(); if (!got && !out.innerHTML) out.innerHTML = `<div class="note">没有听到声音，再试一次吧。</div>`; };
    try { out.innerHTML = ""; rec.start(); btn.textContent = "⏹ 说完了"; btn.classList.add("listening"); }
    catch { idle(); out.innerHTML = `<div class="note err">语音识别启动失败，请刷新网页再试。</div>`; }
  }, 350);
}

// ================= review =================
let R = null;
function startReview(practice) {
  lastPct = 0;
  const list = practice ? S.words.filter((w) => w.starred).map((w) => w.word) : dueList();
  R = { list: shuffle(list), i: 0, show: false, again: [], round: 0, practice: !!practice }; review();
}
function review() {
  view = "review"; header();
  if (R.i >= R.list.length) {
    if (R.again.length) { R.list = R.again; R.again = []; R.i = 0; R.round++; return review(); }
    app.innerHTML = `<div class="card" style="text-align:center"><div class="big">✅ ${R.practice ? "生词本练习完成！" : "复习完成！"}</div><p class="note">${R.practice ? "练习不会改变复习日期。想再练就再点一次「练习生词本」。" : "忘掉的词明天会再出现，也记在了错题本里。"}</p><div class="row" style="justify-content:center">${R.practice ? `<button class="btn ghost" id="nb">回生词本</button>` : ""}<button class="btn" id="home">回主页</button></div></div>`;
    anim("review-done"); confetti();
    if ($("nb")) $("nb").onclick = () => { P.tab = "notebook"; progress(); };
    $("home").onclick = async () => { await loadState().catch(() => {}); home(); }; return;
  }
  const word = R.list[R.i]; const w = meaningOf(word);
  app.innerHTML = `<div class="row" style="margin-top:0;justify-content:space-between"><button class="btn ghost small" id="exit">← ${R.practice ? "回生词本" : "回主页"}</button><span class="label">${R.practice ? "生词本练习" : "Review"} ${R.i + 1}/${R.list.length}${R.round ? " · 再练一次" : ""}</span></div>
   <div class="bar"><div id="pbar" data-to="${(R.i / R.list.length) * 100}" style="width:${lastPct}%"></div></div>
   <div class="card"><div class="row" style="margin-top:0"><span class="word">${esc(w.w)}</span><button class="btn teal small" id="hear">🔊</button>${starBtn(word)}</div><div class="ipa">${esc(w.ipa)}</div>
   ${R.show ? `<div class="zh">${esc(w.zh)}</div>${w.ex ? `<div class="ex" id="exs"><div>${esc(w.ex)}</div><div class="zhs">${esc(w.exzh)}</div></div>` : ""}${wordInfoHTML(word)}
     <div class="actbar"><div class="row" style="margin-top:0">${[[0, "😵 忘了"], [1, "🤔 模糊"], [2, "😎 记得"]].map(([g, t]) => `<button class="btn ${g === 2 ? "teal" : "ghost"}" data-g="${g}">${t}</button>`).join("")}</div></div>`
     : `<div class="hidden-ans" id="rv">想一想它的意思，然后点这里</div>`}</div>`;
  anim("review-" + R.round + "-" + R.i); animateBar();
  $("exit").onclick = R.practice ? () => { P.tab = "notebook"; progress(); } : home; $("hear").onclick = () => say(w.w);
  if (!R.show) say(w.w);
  if ($("rv")) $("rv").onclick = () => { R.show = true; review(); };
  if ($("exs")) $("exs").onclick = (e) => say(w.ex, e.currentTarget);
  app.querySelectorAll("[data-g]").forEach((b) => (b.onclick = () => {
    const g = +b.dataset.g; const first = R.round === 0;
    if (R.practice) { if (g === 0) R.again.push(word); R.show = false; R.i++; return review(); }
    send("review", { today: today(), word, grade: g, firstRound: first, meaning: w.zh });
    if (first) {
      const x = S.words.find((v) => v.word === word);
      if (x) { const IV = [1, 2, 4, 7, 15, 30, 60]; if (g === 0) { x.stage = 0; x.lapses++; } else if (g === 2) x.stage = Math.min(x.stage + 1, 6); x.due = addDays(today(), g === 0 ? 1 : IV[x.stage]); }
      const sd = S.studyDays.find((v) => v.day === today()); if (sd) sd.reviews++; else S.studyDays.push({ day: today(), lessons: 0, reviews: 1 });
      if (g === 0) S.mistakes.unshift({ id: null, kind: "review", prompt: word, answer: null, correct: w.zh, day: today(), fixed: 0 });
    }
    if (g === 0) R.again.push(word); R.show = false; R.i++; review();
  }));
}

// ================= progress page =================
function pronAvg(ls) {
  const all = []; ls.forEach((l) => { try { (JSON.parse(l.speaking || "{}").scores || []).forEach((x) => all.push(x.score)); } catch {} });
  return all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length) + " 分" : "–";
}
let P = { tab: "words", filter: "all" };
function progress(other) {
  view = "progress"; header();
  const st = other || S; const t = today();
  const mastered = st.words.filter((w) => w.stage >= 3).length;
  const weak = st.words.filter((w) => w.lapses > 0).length;
  const unknownN = st.words.filter((w) => w.known === 0).length;
  const r7 = st.reviews7 || {}; const acc = r7.n ? Math.round(((r7.ok || 0) / r7.n) * 100) : null;
  const sAll = (() => { const set = new Set(st.studyDays.map((d) => d.day)); let n = 0, d = t; if (!set.has(d)) d = addDays(d, -1); while (set.has(d)) { n++; d = addDays(d, -1); } return n; })();
  // calendar: one month at a time, Monday first
  const thisMonth = t.slice(0, 7);
  const firstMonth = [...st.studyDays.map((x) => x.day.slice(0, 7)), thisMonth].sort()[0];
  if (!P.month || P.month > thisMonth || P.month < firstMonth) P.month = thisMonth;
  const [cy, cm] = P.month.split("-").map(Number);
  const daysIn = new Date(cy, cm, 0).getDate();
  const lead = (new Date(cy, cm - 1, 1).getDay() + 6) % 7;   // empty cells before the 1st (Monday first)
  const byDay = new Map(st.studyDays.map((x) => [x.day, x]));
  const cal = [];
  for (let i = 0; i < lead; i++) cal.push(`<div class="cal-d empty"></div>`);
  let mDays = 0, mLessons = 0, mReviews = 0;
  for (let n = 1; n <= daysIn; n++) {
    const day = `${P.month}-${pad(n)}`; const x = byDay.get(day);
    if (x) { mDays++; mLessons += x.lessons; mReviews += x.reviews; }
    const tip = x ? `${day} · ${x.lessons ? `学了 ${x.lessons} 集` : ""}${x.lessons && x.reviews ? "，" : ""}${x.reviews ? `复习 ${x.reviews} 个词` : ""}` : day;
    cal.push(`<div class="cal-d ${x ? "done" : ""} ${day === t ? "today" : ""} ${day > t ? "future" : ""}" title="${esc(tip)}"><span>${n}</span>${x ? `<i>${x.lessons ? "📖" : "🔁"}</i>` : ""}</div>`);
  }
  const openM = st.mistakes.filter((m) => !m.fixed);
  const kindName = { quiz: "单词小测", story: "故事题", grammar: "语法", review: "复习忘了", role: "对话" };
  const starred = st.words.filter((w) => w.starred);
  let list = st.words.slice();
  if (P.filter === "weak") list = list.filter((w) => w.lapses > 0);
  if (P.filter === "unknown") list = list.filter((w) => w.known === 0);
  if (P.filter === "known") list = list.filter((w) => w.known === 1);
  if (P.filter === "master") list = list.filter((w) => w.stage >= 3);
  if (P.filter === "due") list = list.filter((w) => w.due <= t);
  const fmtDue = (d) => (d <= t ? "今天复习" : d === addDays(t, 1) ? "明天" : d.slice(5).replace("-", "/"));
  const lessonsByEp = {}; st.lessons.forEach((l) => { (lessonsByEp[l.week + "-" + l.day_id] = lessonsByEp[l.week + "-" + l.day_id] || []).push(l); });
  app.innerHTML = `
   ${other ? `<div class="row" style="margin-top:0"><button class="btn ghost small" id="back">← 返回学员列表</button><span class="label">正在查看 ${esc(st.user.username)} 的进度</span></div>` : ""}
   <div class="card">
     <h2 style="font-size:28px">${other ? esc(st.user.username) + " 的进度" : "我的进度"}</h2>
     <div class="grid4" style="margin-top:14px">
       <div class="kpi"><b>${st.studyDays.length}</b><span>学习天数</span></div>
       <div class="kpi"><b>${sAll}</b><span>🔥 连续天数</span></div>
       <div class="kpi"><b>${st.words.length}</b><span>已学单词 · ${unknownN} 个不认识 · ${mastered} 个已掌握</span></div>
       <div class="kpi"><b>${acc == null ? "–" : acc + "%"}</b><span>近 7 天复习记得率</span></div>
     </div>
     <div class="cal">
       <div class="cal-head"><button class="cal-nav" id="calprev" ${P.month <= firstMonth ? "disabled" : ""} aria-label="上个月">‹</button><b>${cy} 年 ${cm} 月</b><button class="cal-nav" id="calnext" ${P.month >= thisMonth ? "disabled" : ""} aria-label="下个月">›</button></div>
       <div class="cal-grid cal-wk">${["一", "二", "三", "四", "五", "六", "日"].map((x) => `<span>${x}</span>`).join("")}</div>
       <div class="cal-grid">${cal.join("")}</div>
       <p class="note" style="margin:10px 0 0">本月学习 <b>${mDays}</b> 天 · 学了 <b>${mLessons}</b> 集 · 复习 <b>${mReviews}</b> 个词</p><p class="note" style="margin:2px 0 0">📖 学了新课　🔁 只做了复习　红框 = 今天</p>
     </div>
   </div>
   <div class="tabs">${[["words", `单词 (${st.words.length})`], ["notebook", `生词本 (${starred.length})`], ["mistakes", `错题本 (${openM.length})`], ["episodes", "每集成绩"]].map(([k, x]) => `<button class="btn small ${P.tab === k ? "" : "ghost"}" data-tab="${k}">${x}</button>`).join("")}</div>
   <div class="card">
   ${P.tab === "words" ? `
     <div class="tabs" style="margin-top:0">${[["all", "全部"], ["unknown", `不认识 (${unknownN})`], ["known", "认识"], ["due", "今天要复习"], ["weak", `复习忘过 (${weak})`], ["master", "已掌握"]].map(([k, x]) => `<button class="btn small ${P.filter === k ? "teal" : "ghost"}" data-f="${k}">${x}</button>`).join("")}</div>
     <p class="note">"不认识 / 认识"是第一次学这个词时你自己标的，学会了可以点它改过来。圆点 = 记忆等级（共 7 级），复习时选"记得"会升级，"忘了"会回到第 1 级。点单词可以听发音。</p>
     ${list.length ? list.map((w) => { const c = meaningOf(w.word); return `<div class="wrow"><div><span class="w" data-say="${esc(w.word)}">${esc(w.word)}</span> ${w.known == null ? "" : other ? `<span class="tag ${w.known ? "tag-yes" : "tag-no"}">${w.known ? "认识" : "不认识"}</span>` : `<button class="tag tag-btn ${w.known ? "tag-yes" : "tag-no"}" data-toggle="${esc(w.word)}" title="点一下切换">${w.known ? "认识" : "不认识"}</button>`}${w.lapses ? ` <span class="tag">忘过 ${w.lapses} 次</span>` : ""}</div><div class="m">${esc(c.zh || "")}</div><div><div class="dots">${Array.from({ length: STAGES }, (_, i) => `<i class="${i <= w.stage ? "on" : ""}"></i>`).join("")}</div><div class="due">${fmtDue(w.due)}</div></div></div>`; }).join("") : `<p class="note">这里还没有单词。</p>`}` : ""}
   ${P.tab === "notebook" ? `
     <p class="note">学习时点 ☆ 加入生词本的词都在这里，包括故事里点开查过的词。它们也会按遗忘曲线出现在每天的复习里。</p>
     ${starred.length && !other ? `<div class="row" style="margin-top:0"><button class="btn teal" id="nbgo">🃏 练习生词本 (${starred.length})</button></div>` : ""}
     ${starred.length ? starred.map((w) => { const c = meaningOf(w.word); return `<div class="wrow"><div><span class="w" data-say="${esc(w.word)}">${esc(w.word)}</span> <span class="ipa" style="display:inline">${esc(c.ipa || "")}</span></div><div class="m">${esc(c.zh || "")}</div><div>${other ? "" : `<button class="tag tag-btn" data-star="${esc(w.word)}" title="移出生词本">移出</button>`}<div class="due">${fmtDue(w.due)}</div></div></div>`; }).join("") : `<p class="note">生词本还是空的。学单词、复习，或者在故事里点开一个词时，点 ☆ 就能加进来。</p>`}` : ""}
   ${P.tab === "mistakes" ? `
     <p class="note">做错的题都在这里。复习时记住了的单词会自动划掉；其他的，看懂了就点"我记住了"。</p>
     ${openM.length ? openM.map((m) => `<div class="mrow"><span class="tag">${kindName[m.kind] || m.kind}</span><span class="tag">${esc(m.day)}</span>
        <div class="p" style="margin-top:6px">${esc(m.prompt)}</div>
        <div class="a">${m.answer ? `你的答案：<s>${esc(m.answer)}</s> · ` : ""}正确：<b>${esc(m.correct)}</b></div>
        ${!other && m.id ? `<div class="row" style="margin-top:8px"><button class="btn ghost small" data-fix="${m.id}">我记住了 ✓</button></div>` : ""}</div>`).join("") : `<p class="note">没有错题，太棒了！🎉</p>`}
     ${st.mistakes.some((m) => m.fixed) ? `<details style="margin-top:12px"><summary class="note" style="cursor:pointer">已经改正的错题 (${st.mistakes.filter((m) => m.fixed).length})</summary>${st.mistakes.filter((m) => m.fixed).map((m) => `<div class="mrow"><span class="tag">${kindName[m.kind] || m.kind}</span><div class="p">${esc(m.prompt)}</div><div class="a">正确：<b>${esc(m.correct)}</b></div></div>`).join("")}</details>` : ""}` : ""}
   ${P.tab === "episodes" ? `<div class="scroll"><table><thead><tr><th>集数</th><th>第一次完成</th><th>单词小测</th><th>故事题</th><th>语法</th><th>发音</th><th>次数</th></tr></thead><tbody>
     ${EPISODES.map((e) => { const ls = lessonsByEp[epKey(e)]; if (!ls) return `<tr><td>${e.emoji} ${esc(e.title)}</td><td colspan="6" class="note">还没学</td></tr>`; const f = ls[0]; const sc = (v, n) => (v == null ? "–" : v + "/" + (n || "?")); return `<tr><td>${e.emoji} ${esc(e.title)}</td><td>${esc(f.day)}</td><td>${sc(f.quiz, f.quiz_n || 5)}</td><td>${sc(f.story, f.story_n || e.story.length)}</td><td>${sc(f.grammar, f.grammar_n || e.grammar.ex.length)}</td><td>${pronAvg(ls)}</td><td>${ls.length}</td></tr>`; }).join("")}
     </tbody></table></div>
     ${Object.keys(st.feedback || {}).length ? `<h3 style="margin-top:18px">每周反馈</h3>${Object.entries(st.feedback).map(([wk, f]) => `<p>Week ${esc(wk)}：难度 ${esc(f.level || "–")} · 每集 ${esc(f.time || "–")} · 最喜欢 ${esc(f.best || "–")} · 最无聊 ${esc(f.worst || "–")}</p>`).join("")}` : ""}` : ""}
   </div>`;
  anim("progress-" + (other ? other.user.id : "me") + "-" + P.tab + "-" + P.filter);
  if ($("back")) $("back").onclick = coach;
  if ($("nbgo")) $("nbgo").onclick = () => startReview(true);
  app.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => { P.tab = b.dataset.tab; progress(other); }));
  const shiftMonth = (k) => { const d = new Date(cy, cm - 1 + k, 1); P.month = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; progress(other); };
  if ($("calprev")) $("calprev").onclick = () => shiftMonth(-1);
  if ($("calnext")) $("calnext").onclick = () => shiftMonth(1);
  app.querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => { P.filter = b.dataset.f; progress(other); }));
  app.querySelectorAll("[data-say]").forEach((b) => (b.onclick = () => say(b.dataset.say)));
  app.querySelectorAll("[data-toggle]").forEach((b) => (b.onclick = async () => {
    const x = S.words.find((v) => v.word === b.dataset.toggle); if (!x) return;
    const to = x.known ? 0 : 1;
    if (await send("words/mark", { word: x.word, known: to })) { x.known = to; progress(); }
  }));
  app.querySelectorAll("[data-fix]").forEach((b) => (b.onclick = async () => { const id = +b.dataset.fix; if (await send("mistakes/fix", { id })) { const m = S.mistakes.find((x) => x.id === id); if (m) m.fixed = 1; progress(); } }));
}

// ================= coach page =================
async function coach() {
  view = "coach"; header();
  app.innerHTML = `<div class="loading">Loading…</div>`;
  try {
    const { learners } = await api("coach?today=" + today());
    app.innerHTML = `<div class="card"><h2 style="font-size:28px">学员</h2>
      ${learners.length ? `<div class="scroll"><table><thead><tr><th>学员</th><th>学习天数</th><th>最近学习</th><th>完成集数</th><th>单词</th><th>不认识</th><th>生词本</th><th>今天要复习</th><th>未改错题</th><th></th></tr></thead><tbody>
      ${learners.map((l) => `<tr><td><b>${esc(l.username)}</b></td><td>${l.days}</td><td>${esc(l.last_day || "–")}</td><td>${l.episodes}</td><td>${l.words}</td><td>${l.unknown}</td><td>${l.starred}</td><td>${l.due}</td><td>${l.open_mistakes}</td><td><button class="btn small" data-uid="${l.id}">查看</button></td></tr>`).join("")}
      </tbody></table></div>` : `<p class="note">还没有学员注册。把网址和邀请码发给 Ysa 吧。</p>`}</div>`;
    anim("coach");
    app.querySelectorAll("[data-uid]").forEach((b) => (b.onclick = async () => { const st = await api(`state?uid=${b.dataset.uid}&today=${today()}`); P = { tab: "words", filter: "all" }; progress(st); }));
  } catch (e) { app.innerHTML = `<div class="card err">${esc(e.message)}</div>`; }
}

// ================= boot =================
(async () => {
  try { await loadContent(); } catch { app.innerHTML = `<div class="card err">课程内容加载失败，请刷新页面。</div>`; return; }
  try { const r = await api("me"); ME = r.user; await afterLogin(); }
  catch (e) { if (e.status === 401) showLogin(); else app.innerHTML = `<div class="card err">${esc(e.message)}</div>`; }
  window.addEventListener("online", flushQueue);
})();
})();

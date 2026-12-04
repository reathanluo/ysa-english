// Ysa's English Trip API (Cloudflare Pages Functions + D1)
// All routes live under /api/*. Auth is a random session token in an HttpOnly cookie.

const INTERVALS = [1, 2, 4, 7, 15, 30, 60]; // days until next review, by stage
const SESSION_DAYS = 60;
const PBKDF2_ITER = 100000;

// ---------- helpers ----------
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const err = (status, message) => json({ error: message }, status);
const now = () => Date.now();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const b64url = (buf) => b64(buf).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const isDay = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
function addDays(day, n) {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
async function sha256(text) {
  return b64(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}
async function hashPassword(password, saltB64) {
  const salt = saltB64 ? Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0)) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITER }, key, 256);
  return { hash: b64(bits), salt: b64(salt) };
}
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
function cookie(token, maxAge, secure) {
  return `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}
const str = (v, max = 500) => (v == null ? null : String(v).slice(0, max));
const int = (v) => (Number.isFinite(+v) ? Math.round(+v) : null);

async function readBody(request) {
  const ct = request.headers.get("content-type") || "";
  if (!ct.includes("application/json")) throw new HttpError(415, "JSON only");
  const text = await request.text();
  if (text.length > 200000) throw new HttpError(413, "Too large");
  try { return JSON.parse(text || "{}"); } catch { throw new HttpError(400, "Bad JSON"); }
}
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

async function currentUser(env, request) {
  const m = (request.headers.get("cookie") || "").match(/(?:^|;\s*)sid=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  const row = await env.DB.prepare(
    "SELECT u.id, u.username, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?"
  ).bind(await sha256(m[1]), now()).first();
  return row || null;
}
async function newSession(env, userId, secure) {
  const raw = b64url(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(await sha256(raw), userId, now() + SESSION_DAYS * 86400000).run();
  return cookie(raw, SESSION_DAYS * 86400, secure);
}
async function touchDay(env, uid, day, field) {
  await env.DB.prepare(
    `INSERT INTO study_days (user_id, day, ${field}) VALUES (?, ?, 1)
     ON CONFLICT(user_id, day) DO UPDATE SET ${field} = ${field} + 1`
  ).bind(uid, day).run();
}

// ---------- route handlers ----------
const routes = {
  async "POST register"({ env, request, secure }) {
    const { username, password, invite } = await readBody(request);
    const name = String(username || "").trim();
    if (!/^[A-Za-z0-9_.-]{2,30}$/.test(name)) throw new HttpError(400, "用户名只能用 2–30 个字母、数字或 _ . -");
    if (String(password || "").length < 8) throw new HttpError(400, "密码至少 8 位");
    let role = null;
    if (env.INVITE_CODE && invite === env.INVITE_CODE) role = "learner";
    if (env.COACH_CODE && invite === env.COACH_CODE) role = "coach";
    if (!role) throw new HttpError(403, "邀请码不对");
    const exists = await env.DB.prepare("SELECT 1 FROM users WHERE username = ?").bind(name).first();
    if (exists) throw new HttpError(409, "这个用户名已经被用了");
    const { hash, salt } = await hashPassword(String(password));
    const r = await env.DB.prepare("INSERT INTO users (username, pass_hash, salt, role, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(name, hash, salt, role, now()).run();
    const uid = r.meta.last_row_id;
    return json({ ok: true, user: { id: uid, username: name, role } }, 200, { "set-cookie": await newSession(env, uid, secure) });
  },

  async "POST login"({ env, request, secure }) {
    const { username, password } = await readBody(request);
    const name = String(username || "").trim();
    const since = now() - 15 * 60000;
    const fails = await env.DB.prepare("SELECT COUNT(*) AS n FROM login_fail WHERE username = ? AND at > ?").bind(name, since).first();
    if (fails && fails.n >= 8) throw new HttpError(429, "尝试太多次了，请 15 分钟后再试");
    const u = await env.DB.prepare("SELECT id, username, role, pass_hash, salt FROM users WHERE username = ?").bind(name).first();
    const check = await hashPassword(String(password || ""), u ? u.salt : undefined);
    if (!u || !safeEqual(check.hash, u.pass_hash)) {
      await env.DB.prepare("INSERT INTO login_fail (username, at) VALUES (?, ?)").bind(name, now()).run();
      throw new HttpError(401, "用户名或密码不对");
    }
    await env.DB.prepare("DELETE FROM login_fail WHERE username = ?").bind(name).run();
    await env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now()).run();
    return json({ ok: true, user: { id: u.id, username: u.username, role: u.role } }, 200, { "set-cookie": await newSession(env, u.id, secure) });
  },

  async "POST logout"({ env, request, secure }) {
    const m = (request.headers.get("cookie") || "").match(/(?:^|;\s*)sid=([A-Za-z0-9_-]+)/);
    if (m) await env.DB.prepare("DELETE FROM sessions WHERE token = ?").bind(await sha256(m[1])).run();
    return json({ ok: true }, 200, { "set-cookie": cookie("", 0, secure) });
  },

  async "GET me"({ user }) {
    return json({ user });
  },

  // Everything the app needs for one learner. A coach may pass ?uid= to read a learner.
  async "GET state"({ env, user, url }) {
    let uid = user.id;
    if (url.searchParams.get("uid")) {
      if (user.role !== "coach") throw new HttpError(403, "Not allowed");
      uid = int(url.searchParams.get("uid"));
    }
    const today = isDay(url.searchParams.get("today")) ? url.searchParams.get("today") : new Date().toISOString().slice(0, 10);
    const [owner, words, lessons, days, mistakes, settings, feedback, reviewStats] = await env.DB.batch([
      env.DB.prepare("SELECT id, username, role, created_at FROM users WHERE id = ?").bind(uid),
      env.DB.prepare("SELECT word, stage, due, first_learned, lapses, known, starred, source FROM words WHERE user_id = ? ORDER BY first_learned, word").bind(uid),
      env.DB.prepare("SELECT week, day_id, quiz, story, grammar, quiz_n, story_n, grammar_n, speaking, day, at FROM lessons WHERE user_id = ? ORDER BY at").bind(uid),
      env.DB.prepare("SELECT day, lessons, reviews FROM study_days WHERE user_id = ? ORDER BY day").bind(uid),
      env.DB.prepare("SELECT id, week, day_id, kind, prompt, answer, correct, day, fixed FROM mistakes WHERE user_id = ? ORDER BY at DESC LIMIT 300").bind(uid),
      env.DB.prepare("SELECT data FROM settings WHERE user_id = ?").bind(uid),
      env.DB.prepare("SELECT week, data FROM feedback WHERE user_id = ?").bind(uid),
      env.DB.prepare("SELECT COUNT(*) AS n, SUM(CASE WHEN grade = 2 THEN 1 ELSE 0 END) AS ok FROM reviews WHERE user_id = ? AND day >= ?").bind(uid, addDays(today, -6)),
    ]);
    if (!owner.results[0]) throw new HttpError(404, "No such user");
    return json({
      user: owner.results[0],
      today,
      words: words.results,
      lessons: lessons.results,
      studyDays: days.results,
      mistakes: mistakes.results,
      settings: settings.results[0] ? JSON.parse(settings.results[0].data) : {},
      feedback: Object.fromEntries(feedback.results.map((f) => [f.week, JSON.parse(f.data)])),
      reviews7: reviewStats.results[0],
    });
  },

  async "POST lesson"({ env, user, request }) {
    const b = await readBody(request);
    if (!isDay(b.today)) throw new HttpError(400, "today required");
    const week = int(b.week), dayId = int(b.day_id);
    const s = b.scores || {};
    const stmts = [
      env.DB.prepare(`INSERT INTO lessons (user_id, week, day_id, quiz, story, grammar, quiz_n, story_n, grammar_n, speaking, day, at)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(user.id, week, dayId, int(s.quiz), int(s.story), int(s.grammar), int(s.quiz_n), int(s.story_n), int(s.grammar_n),
              JSON.stringify(b.speaking || {}).slice(0, 2000), b.today, now()),
    ];
    // New words go into review. A word she already knew (认识) starts one level higher.
    const marks = b.marks && typeof b.marks === "object" ? b.marks : {};
    for (const w of (b.words || []).slice(0, 60)) {
      const word = str(w, 80);
      const k = marks[word] === true || marks[word] === 1 ? 1 : marks[word] === false || marks[word] === 0 ? 0 : null;
      const stage = k === 1 ? 1 : 0;
      stmts.push(env.DB.prepare(`INSERT INTO words (user_id, word, stage, due, first_learned, known, marked_at) VALUES (?, ?, ?, ?, ?, ?, ?)
                                 ON CONFLICT(user_id, word) DO UPDATE SET known = COALESCE(excluded.known, words.known), source = 'lesson',
                                   marked_at = CASE WHEN excluded.known IS NULL THEN words.marked_at ELSE excluded.marked_at END`)
        .bind(user.id, word, stage, addDays(b.today, INTERVALS[stage]), b.today, k, k == null ? null : now()));
    }
    for (const m of (b.mistakes || []).slice(0, 60)) {
      stmts.push(env.DB.prepare(`INSERT INTO mistakes (user_id, week, day_id, kind, prompt, answer, correct, day, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(user.id, week, dayId, str(m.kind, 20) || "quiz", str(m.prompt), str(m.answer), str(m.correct) || "", b.today, now()));
    }
    stmts.push(env.DB.prepare(`INSERT INTO study_days (user_id, day, lessons) VALUES (?, ?, 1)
                               ON CONFLICT(user_id, day) DO UPDATE SET lessons = lessons + 1`).bind(user.id, b.today));
    await env.DB.batch(stmts);
    return json({ ok: true });
  },

  // Spaced repetition: the server decides the next due date.
  async "POST review"({ env, user, request }) {
    const b = await readBody(request);
    if (!isDay(b.today)) throw new HttpError(400, "today required");
    const word = str(b.word, 80), grade = int(b.grade);
    if (![0, 1, 2].includes(grade)) throw new HttpError(400, "grade 0-2");
    const w = await env.DB.prepare("SELECT stage, lapses FROM words WHERE user_id = ? AND word = ?").bind(user.id, word).first();
    if (!w) throw new HttpError(404, "Unknown word");
    const stmts = [env.DB.prepare("INSERT INTO reviews (user_id, word, grade, day, at) VALUES (?, ?, ?, ?, ?)").bind(user.id, word, grade, b.today, now())];
    let stage = w.stage, due = null;
    if (b.firstRound !== false) {
      if (grade === 0) stage = 0;
      else if (grade === 2) stage = Math.min(stage + 1, INTERVALS.length - 1);
      due = addDays(b.today, grade === 0 ? 1 : INTERVALS[stage]);
      stmts.push(env.DB.prepare("UPDATE words SET stage = ?, due = ?, lapses = lapses + ? WHERE user_id = ? AND word = ?")
        .bind(stage, due, grade === 0 ? 1 : 0, user.id, word));
      if (grade === 0) {
        stmts.push(env.DB.prepare(`INSERT INTO mistakes (user_id, kind, prompt, answer, correct, day, at) VALUES (?, 'review', ?, NULL, ?, ?, ?)`)
          .bind(user.id, word, str(b.meaning) || "", b.today, now()));
      }
      if (grade === 2) {
        stmts.push(env.DB.prepare("UPDATE mistakes SET fixed = 1 WHERE user_id = ? AND kind = 'review' AND prompt = ? AND fixed = 0").bind(user.id, word));
      }
      stmts.push(env.DB.prepare(`INSERT INTO study_days (user_id, day, reviews) VALUES (?, ?, 1)
                                 ON CONFLICT(user_id, day) DO UPDATE SET reviews = reviews + 1`).bind(user.id, b.today));
    }
    await env.DB.batch(stmts);
    return json({ ok: true, stage, due });
  },

  // Change a word's 认识 / 不认识 mark later (from the progress page).
  async "POST words/mark"({ env, user, request }) {
    const b = await readBody(request);
    const known = b.known ? 1 : 0;
    const r = await env.DB.prepare("UPDATE words SET known = ?, marked_at = ? WHERE user_id = ? AND word = ?").bind(known, now(), user.id, str(b.word, 80)).run();
    if (!r.meta.changes) throw new HttpError(404, "Unknown word");
    return json({ ok: true });
  },

  // 生词本: save or remove a word. A word she only looked up (not taught yet) is added to review too.
  async "POST words/star"({ env, user, request }) {
    const b = await readBody(request);
    const word = str(b.word, 80);
    if (!word) throw new HttpError(400, "word required");
    const day = isDay(b.today) ? b.today : new Date().toISOString().slice(0, 10);
    if (b.starred) {
      await env.DB.prepare(`INSERT INTO words (user_id, word, stage, due, first_learned, known, marked_at, starred, source) VALUES (?, ?, 0, ?, ?, 0, ?, 1, 'lookup')
                            ON CONFLICT(user_id, word) DO UPDATE SET starred = 1`).bind(user.id, word, addDays(day, 1), day, now()).run();
    } else {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM words WHERE user_id = ? AND word = ? AND source = 'lookup'").bind(user.id, word),
        env.DB.prepare("UPDATE words SET starred = 0 WHERE user_id = ? AND word = ?").bind(user.id, word),
      ]);
    }
    return json({ ok: true });
  },

  // Pronunciation check: the browser uploads a short recording, Workers AI (Whisper) writes down what it heard.
  async "POST transcribe"({ env, request }) {
    if (!env.AI) throw new HttpError(501, "Speech recognition not configured");
    const buf = await request.arrayBuffer();
    if (buf.byteLength < 1000) throw new HttpError(400, "录音太短了");
    if (buf.byteLength > 4 * 1024 * 1024) throw new HttpError(413, "录音太长了");
    const bytes = new Uint8Array(buf);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    let text = "";
    try {
      const r = await env.AI.run("@cf/openai/whisper-large-v3-turbo", { audio: btoa(bin), language: "en", vad_filter: true });
      text = (r && r.text) || "";
    } catch (e) {
      console.error("whisper-large-v3-turbo failed", e);
      const r = await env.AI.run("@cf/openai/whisper", { audio: [...bytes] });
      text = (r && r.text) || "";
    }
    return json({ text: text.trim() });
  },

  // Role-play: AI checks the sentence she typed. Returns {verdict: good|ok|fix, corrected, tip}.
  async "POST check"({ env, request }) {
    if (!env.AI) throw new HttpError(501, "AI not configured");
    const b = await readBody(request);
    const answer = str(b.answer, 400);
    if (!answer) throw new HttpError(400, "answer required");
    const sys = `You are a friendly English teacher for a Chinese learner at B1 level. She is doing a role-play and typed what she would say.
Judge it: does it do what the task asks, and is it correct, natural English? Small spelling or capital-letter slips count as "ok", not "fix".
Reply with JSON only, no other text:
{"verdict":"good|ok|fix","corrected":"her sentence with the fewest changes that make it correct and natural","tip":"one short tip in simple Chinese (under 40 characters)"}
"good" = correct and natural. "ok" = meaning is right but there are small mistakes or it sounds a bit unnatural. "fix" = grammar mistakes, or it does not do what the task asks.
If it is already good, "corrected" is her sentence unchanged and "tip" praises one thing she did well.`;
    const usr = `Scene: ${str(b.scene, 300)}
The other person says: "${str(b.agent, 300)}"
Her task (in Chinese): ${str(b.intent, 200)}
A model answer: "${str(b.model, 300)}"
What she typed: "${answer}"`;
    const r = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
      messages: [{ role: "system", content: sys }, { role: "user", content: usr }], max_tokens: 220, temperature: 0.2,
    });
    // The model usually returns text; some versions hand back the JSON already parsed.
    let out = r && typeof r.response === "object" ? r.response : null;
    if (!out) {
      const m = String((r && r.response) || "").match(/\{[\s\S]*\}/);
      try { out = m && JSON.parse(m[0]); } catch {}
    }
    if (!out || !["good", "ok", "fix"].includes(out.verdict)) throw new HttpError(502, "AI 没有给出结果，请再试一次");
    return json({ verdict: out.verdict, corrected: String(out.corrected || "").slice(0, 400), tip: String(out.tip || "").slice(0, 120) });
  },

  async "POST mistakes/fix"({ env, user, request }) {
    const b = await readBody(request);
    await env.DB.prepare("UPDATE mistakes SET fixed = 1 WHERE id = ? AND user_id = ?").bind(int(b.id), user.id).run();
    return json({ ok: true });
  },

  async "POST settings"({ env, user, request }) {
    const b = await readBody(request);
    const data = JSON.stringify(b.data || {});
    if (data.length > 30000) throw new HttpError(413, "Settings too large");
    await env.DB.prepare("INSERT INTO settings (user_id, data) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data").bind(user.id, data).run();
    return json({ ok: true });
  },

  async "POST feedback"({ env, user, request }) {
    const b = await readBody(request);
    await env.DB.prepare(`INSERT INTO feedback (user_id, week, data, at) VALUES (?, ?, ?, ?)
                          ON CONFLICT(user_id, week) DO UPDATE SET data = excluded.data, at = excluded.at`)
      .bind(user.id, int(b.week) || 1, JSON.stringify(b.data || {}).slice(0, 4000), now()).run();
    return json({ ok: true });
  },

  // Import progress from the offline Week 1 file (its localStorage JSON).
  async "POST import"({ env, user, request }) {
    const b = await readBody(request);
    const st = b.state || {};
    if (!isDay(b.today) || typeof st !== "object") throw new HttpError(400, "Bad import");
    const stmts = [];
    let n = 0;
    for (const [word, w] of Object.entries(st.words || {}).slice(0, 500)) {
      if (!w || !isDay(w.due)) continue;
      const first = (w.hist && w.hist[0] && isDay(w.hist[0][0])) ? w.hist[0][0] : addDays(w.due, -1);
      const lapses = (w.hist || []).filter((h) => h[1] === 0).length;
      stmts.push(env.DB.prepare(`INSERT INTO words (user_id, word, stage, due, first_learned, lapses) VALUES (?, ?, ?, ?, ?, ?)
                                 ON CONFLICT(user_id, word) DO NOTHING`)
        .bind(user.id, str(word, 80), Math.max(0, Math.min(6, int(w.stage) || 0)), w.due, first, lapses));
      n++;
    }
    for (const [dayId, day] of Object.entries(st.done || {})) {
      if (!isDay(day)) continue;
      const sc = (st.scores || {})[dayId] || {};
      stmts.push(env.DB.prepare(`INSERT INTO lessons (user_id, week, day_id, quiz, story, grammar, day, at) VALUES (?, 1, ?, ?, ?, ?, ?, ?)`)
        .bind(user.id, int(dayId), int(sc.check), int(sc.story), int(sc.grammar), day, now()));
    }
    for (const [day, log] of Object.entries(st.log || {})) {
      if (!isDay(day)) continue;
      stmts.push(env.DB.prepare(`INSERT INTO study_days (user_id, day, lessons, reviews) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, day) DO NOTHING`)
        .bind(user.id, day, int(log.lesson) || 0, int(log.review) || 0));
    }
    if (st.feedback) stmts.push(env.DB.prepare(`INSERT OR IGNORE INTO feedback (user_id, week, data, at) VALUES (?, 1, ?, ?)`).bind(user.id, JSON.stringify(st.feedback).slice(0, 4000), now()));
    if (stmts.length) await env.DB.batch(stmts);
    return json({ ok: true, words: n });
  },

  // Coach overview of every learner.
  async "GET coach"({ env, user, url }) {
    if (user.role !== "coach") throw new HttpError(403, "Coach only");
    const today = isDay(url.searchParams.get("today")) ? url.searchParams.get("today") : new Date().toISOString().slice(0, 10);
    const { results } = await env.DB.prepare(`
      SELECT u.id, u.username,
        (SELECT COUNT(*) FROM words w WHERE w.user_id = u.id) AS words,
        (SELECT COUNT(*) FROM words w WHERE w.user_id = u.id AND w.due <= ?) AS due,
        (SELECT COUNT(*) FROM words w WHERE w.user_id = u.id AND w.known = 0) AS unknown,
        (SELECT COUNT(*) FROM words w WHERE w.user_id = u.id AND w.starred = 1) AS starred,
        (SELECT COUNT(*) FROM study_days d WHERE d.user_id = u.id) AS days,
        (SELECT MAX(day) FROM study_days d WHERE d.user_id = u.id) AS last_day,
        (SELECT COUNT(DISTINCT week || '-' || day_id) FROM lessons l WHERE l.user_id = u.id) AS episodes,
        (SELECT COUNT(*) FROM mistakes m WHERE m.user_id = u.id AND m.fixed = 0) AS open_mistakes
      FROM users u WHERE u.role = 'learner' ORDER BY u.username`).bind(today).all();
    return json({ learners: results });
  },
};

export async function onRequest(context) {
  const { request, env, params } = context;
  const url = new URL(request.url);
  const path = (params.route || []).join("/");
  const key = `${request.method} ${path}`;
  const handler = routes[key];
  if (!handler) return err(404, "Not found");
  try {
    if (!env.DB) throw new HttpError(500, "Database not configured");
    const secure = url.protocol === "https:";
    const open = ["POST register", "POST login", "POST logout"].includes(key);
    const user = open ? null : await currentUser(env, request);
    if (!open && !user) return err(401, "请先登录");
    return await handler({ env, request, url, user, secure });
  } catch (e) {
    if (e instanceof HttpError) return err(e.status, e.message);
    console.error(e);
    return err(500, "Server error");
  }
}

-- Ysa's English Trip: database schema (Cloudflare D1 / SQLite)

CREATE TABLE users (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  username    TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass_hash   TEXT NOT NULL,           -- PBKDF2-SHA256, base64
  salt        TEXT NOT NULL,           -- base64
  role        TEXT NOT NULL DEFAULT 'learner' CHECK (role IN ('learner','coach')),
  created_at  INTEGER NOT NULL
);

CREATE TABLE sessions (
  token       TEXT PRIMARY KEY,        -- sha256 of the cookie value
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  INTEGER NOT NULL
);

-- One row per word the learner has met. stage/due drive spaced repetition.
CREATE TABLE words (
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  word          TEXT NOT NULL,
  stage         INTEGER NOT NULL DEFAULT 0,
  due           TEXT NOT NULL,         -- YYYY-MM-DD in the learner's local time
  first_learned TEXT NOT NULL,
  lapses        INTEGER NOT NULL DEFAULT 0,  -- times forgotten
  PRIMARY KEY (user_id, word)
);

-- Every review answer: 0 forgot, 1 fuzzy, 2 remembered.
CREATE TABLE reviews (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  word     TEXT NOT NULL,
  grade    INTEGER NOT NULL,
  day      TEXT NOT NULL,
  at       INTEGER NOT NULL
);

-- Every finished episode (replays included).
CREATE TABLE lessons (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week     INTEGER NOT NULL,
  day_id   INTEGER NOT NULL,
  quiz     INTEGER, story INTEGER, grammar INTEGER,
  quiz_n   INTEGER, story_n INTEGER, grammar_n INTEGER,
  speaking TEXT,                       -- JSON: shadowing/role-play self-ratings
  day      TEXT NOT NULL,
  at       INTEGER NOT NULL
);

-- Wrong answers, so she can see and redo her mistakes.
CREATE TABLE mistakes (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week      INTEGER, day_id INTEGER,
  kind      TEXT NOT NULL,             -- quiz | story | grammar | review
  prompt    TEXT NOT NULL,
  answer    TEXT,                      -- what she chose (null = 不知道 / forgot)
  correct   TEXT NOT NULL,
  day       TEXT NOT NULL,
  at        INTEGER NOT NULL,
  fixed     INTEGER NOT NULL DEFAULT 0 -- 1 once she gets it right later
);

CREATE TABLE study_days (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day      TEXT NOT NULL,
  lessons  INTEGER NOT NULL DEFAULT 0,
  reviews  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE feedback (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week     INTEGER NOT NULL,
  data     TEXT NOT NULL,
  at       INTEGER NOT NULL,
  PRIMARY KEY (user_id, week)
);

CREATE TABLE settings (
  user_id  INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data     TEXT NOT NULL
);

CREATE INDEX idx_reviews_user ON reviews(user_id, at);
CREATE INDEX idx_lessons_user ON lessons(user_id, at);
CREATE INDEX idx_mistakes_user ON mistakes(user_id, fixed, at);
CREATE INDEX idx_sessions_user ON sessions(user_id);

-- Failed logins, for simple brute-force protection.
CREATE TABLE login_fail (
  username TEXT NOT NULL COLLATE NOCASE,
  at       INTEGER NOT NULL
);
CREATE INDEX idx_login_fail ON login_fail(username, at);

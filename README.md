# Ysa's English Trip

Story-based English lessons for Ysa, with spaced-repetition review, a mistakes notebook and a progress page. A coach account (Yuxuan) can see each learner's progress.

- **Front end:** plain HTML/CSS/JS in `public/`. No build step, and no outside fonts or scripts, so nothing gets blocked in China.
- **Back end:** Cloudflare Pages Functions in `functions/api/`.
- **Database:** Cloudflare D1 (SQLite), schema in `migrations/`.
- **Cost:** $0 on Cloudflare's free tier.

## Deploy (first time, about 10 minutes)

You need Node.js 18+ and a free Cloudflare account (https://dash.cloudflare.com/sign-up).

```bash
git clone https://github.com/<you>/ysa-english.git
cd ysa-english
npm install

# 1. Log in to Cloudflare (opens your browser)
npx wrangler login

# 2. Create the database, then paste the printed database_id into wrangler.toml
npx wrangler d1 create ysa-english-db

# 3. Create the tables
npm run db:remote

# 4. Create the Pages project and publish the site
npx wrangler pages project create ysa-english --production-branch main
npm run deploy

# 5. Set the invite codes (choose your own; Ysa needs the learner one to sign up)
npx wrangler pages secret put INVITE_CODE --project-name ysa-english
npx wrangler pages secret put COACH_CODE  --project-name ysa-english
npm run deploy   # publish again so the codes take effect
```

The site is now live at `https://ysa-english.pages.dev` (the exact address is printed by `npm run deploy`).

1. Open the site, tap **注册**, and sign up with your **COACH_CODE**. That makes your account the coach account.
2. Send Ysa the address and the **INVITE_CODE**. She signs up the same way.
3. If she used the offline file before: in the file, open **设置 → 导出进度** and copy the text. On the website, paste it into **设置 → 从离线版导入进度**.

## Updating

- **Change code or content:** edit the files, then run `npm run deploy`.
- **Add a new week:** write `content-src/weekN.js` (copy the format of `week2.js`), then run `node scripts/build-week.js N` to create `public/content/weekN.json` and list it in `index.json`. Run `node scripts/validate.js` to check that no word, title, sentence or grammar topic repeats, then `npm run deploy`. Progress carries over automatically.
- **Word look-up (tap a word):** meanings and pronunciations come from `public/content/glossary.json`. After adding a week, rebuild it from the free ECDICT dictionary (details at the top of `scripts/build-glossary.py`):
  `curl -L -o /tmp/ecdict.csv https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv && python3 scripts/build-glossary.py /tmp/ecdict.csv`
- **Word forms and roots (单词 card):** roots and related words are hand-written in `content-src/word-roots.json`; forms come from ECDICT. After adding a week, add its words there and run `python3 scripts/build-wordinfo.py /tmp/ecdict.csv`.
- **Change the database:** add a new file in `migrations/` (for example `0002_xxx.sql`), then run `npm run db:remote`.

## Content so far

| Week | Story | Episodes |
|---|---|---|
| 1 | Mia in Bangkok | Flight Delayed · The Wrong Coffee · Lost Phone in a Taxi · Hotel Room Mix-up · The Neighbour's Cat · Rain Ruins the Plan · The Way Home |
| 2 | Back in Shanghai | Monday Again · Apartment Hunting · A Cold That Won't Go Away · Trying Something New · Grandma's Recipe · The Video Call · Getting Ready |
| 3 | Leo in Shanghai | Welcome to Shanghai · Too Much Food · The Mystery Bag · Bargain Hunting · The Bund at Night · Meeting the Family · The Last Night |
| 4 | Tokyo Together | Lost in Shinjuku · A New Haircut · The Ramen Machine · The Onsen Rules · Tomorrow at This Time · Almost Said It · The Question |

Total: 28 episodes and 192 new words, with no word taught twice. Day 7 of each week is a review episode that brings back 8 of that week's words on purpose.

## Run it on your Mac

```bash
printf 'INVITE_CODE=test-learner\nCOACH_CODE=test-coach\n' > .dev.vars
npm run db:local
npm run dev        # http://localhost:8788
```

The pronunciation check and the role-play answer check use Workers AI, which always runs on Cloudflare, so `npm run dev` needs you to be logged in (`npx wrangler login`). It uses a little of the free daily allowance (10,000 neurons/day, about 3.5 hours of audio).

## China access

`*.pages.dev` addresses can be slow or blocked in mainland China, and this changes over time and between networks. If Ysa can't open the site without a VPN, the cheapest fix is a custom domain (about US$10/year) added under **Pages → ysa-english → Custom domains**. If that is still unreliable, the same code can move to a mainland host, which needs ICP filing (备案).

## Pronunciation check

The learner records a sentence, the browser uploads it to `POST /api/transcribe`, and Workers AI (`@cf/openai/whisper-large-v3-turbo`) writes down what it heard. The app compares that with the target sentence word by word. If the AI binding isn't available, the app falls back to the browser's own speech recognition. The binding is the `[ai]` section in `wrangler.toml`.

## Role-play check

In 对话, Ysa types what she would say. The app sends it to `POST /api/check`, and Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) says whether it is good, nearly right, or needs fixing, with a corrected sentence and a short tip in Chinese. One check uses a few neurons, well inside the free 10,000 a day. If she taps 我不会, or the answer needs fixing, the turn goes into 错题本. If the AI is unavailable, she sees the model answer to compare.

## API

All routes are under `/api`. They take and return JSON, and are authenticated with an HttpOnly `sid` cookie.

| Route | What it does |
|---|---|
| `POST register` | `{username, password, invite}`. The invite code decides the role (learner or coach). |
| `POST login` / `POST logout` | Session cookie. Locks for 15 min after 8 failed attempts. |
| `GET state?today=` | Everything for one learner: words, lessons, study days, mistakes, settings, feedback. A coach can add `uid=`. |
| `POST lesson` | Finished episode: scores, new words, mistakes. |
| `POST review` | `{word, grade 0/1/2}`. The server sets the next review date (1, 2, 4, 7, 15, 30, 60 days). |
| `POST mistakes/fix` | Mark a mistake as learned. |
| `POST settings` / `POST feedback` | Voice and speed settings, end-of-week feedback. |
| `POST import` | Import progress from the offline file. |
| `POST transcribe` | Raw audio in, `{text}` out (Workers AI Whisper). |
| `POST words/mark` | `{word, known}`: change a word's 认识/不认识 mark. |
| `POST words/star` | `{word, starred, today}`: add a word to or remove it from 生词本. A word she only looked up joins the review schedule. |
| `POST check` | `{scene, agent, intent, model, answer}` in, `{verdict, corrected, tip}` out (Workers AI Llama). |
| `GET coach` | Summary of every learner (coach only). |

Passwords are hashed with PBKDF2-SHA256 (100k iterations). Only a hash of each session token is stored.

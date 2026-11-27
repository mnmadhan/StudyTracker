# StudyTracker — AI Roadmap Generator + Adaptive Tracker

- **`backend/`** — Express API: accounts (email + password), cloud sync, and the Gemini-powered
  AI features. Needs a Postgres database. The Gemini key never leaves the server.
- **`frontend/`** — React (Vite) app, also packaged for Android with Capacitor.

## Accounts and sync

Sign in on any device and your goals, phases, topics and progress are the same everywhere.

- Changes are saved on the device instantly (the app works offline) and pushed to your account
  about a second later. Other devices pick them up when you open/focus the app, when the network
  returns, or within 30 seconds.
- If two devices edit before syncing, the copies are **merged** (nothing is overwritten). The one
  trade-off: something you deleted on one device can reappear if the other device still had it.
- Goals created before accounts existed are uploaded to your account on first sign-in.
- Account menu (top right): sync status, *Sync now*, *Sign out*, *Delete account*.

## Run locally

```bash
# 1. A Postgres database (any works). Quick local one with Docker:
docker run -d --name st-pg -e POSTGRES_PASSWORD=pw -p 5432:5432 postgres:16

# 2. Backend
cd backend
cp .env.example .env     # fill GEMINI_API_KEY, JWT_SECRET, DATABASE_URL=postgres://postgres:pw@localhost:5432/postgres
npm install
npm start                # http://localhost:8787  (tables are created automatically)
npm test                 # integration tests (needs DATABASE_URL)

# 3. Frontend
cd ../frontend
cp .env.example .env
npm install
npm run dev              # http://localhost:5173
```

## Deploy

**Database** — create a free Postgres (Neon / Supabase) and copy its connection string.

**Backend (Render, Railway, Fly …)** — root dir `backend`, build `npm install`, start `npm start`.
Environment variables: `GEMINI_API_KEY`, `DATABASE_URL`, `JWT_SECRET`, `NODE_ENV=production`,
`ALLOWED_ORIGINS` (your website's origin, if you host one). Do not commit `.env`.

**Frontend** — `VITE_API_BASE_URL=https://your-backend npm run build`, then host `dist/` anywhere static.

**Android** — after changing the frontend:

```bash
cd frontend
npm run build
npx cap sync android
npx cap open android     # build/sign the APK in Android Studio
```

The app id is `com.studytracker.app` (change it in `capacitor.config.json`, `android/app/build.gradle`
and the Java package if you want your own). Keep your signing keystore out of git.

## Security notes

- AI endpoints require a signed-in user and are limited per user (burst + daily cap, `AI_DAILY_LIMIT`).
- Passwords are hashed with bcrypt; login/register are rate-limited. There is no email
  verification or password-reset flow yet — add one (e.g. via an email provider) before inviting the public.
- AI-suggested resource links can be wrong; treat them as suggestions.

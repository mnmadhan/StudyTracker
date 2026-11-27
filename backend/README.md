# StudyTracker Backend

Express API: accounts (JWT), per-user cloud sync, and Gemini-powered AI endpoints.
See the root README for setup and deployment. Config lives in `.env.example`.

## Endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/health` | – | liveness |
| POST | `/api/auth/register` `/api/auth/login` | – | `{email,password}` -> `{token,user}` |
| GET/DELETE | `/api/auth/me` | Bearer | validate token / delete account |
| GET | `/api/sync` | Bearer | `{data,version,updatedAt}` |
| PUT | `/api/sync` | Bearer | `{data,baseVersion}`; `409` + current copy if another device saved first |
| POST | `/api/roadmap/generate` `/extend` | Bearer | AI roadmap |
| POST | `/api/tracker/replan` `/daily-plan` | Bearer | AI pace check / today's plan (`today` = client local date `YYYY-MM-DD`) |

`npm test` runs `test/api.test.js` against the Postgres in `DATABASE_URL`.

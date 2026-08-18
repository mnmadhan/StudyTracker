# StudyTracker Backend

Express proxy in front of Google Gemini. Keeps the API key server-side.

## Setup

```bash
cp .env.example .env
# paste your free key from https://aistudio.google.com/apikey into GEMINI_API_KEY
npm install
npm start        # or: npm run dev  (auto-restarts on file changes)
```

Env vars (see `.env.example`):

| Var | Required | Default | Notes |
|---|---|---|---|
| `GEMINI_API_KEY` | yes | — | Free tier, no credit card needed |
| `GEMINI_MODEL` | no | `gemini-3.6-flash` | Google shut down `gemini-2.0-flash` on June 1, 2026. 3.6 Flash still has a rate-limited free tier via AI Studio, but its paid rate ($1.50/$7.50 per 1M input/output tokens as of Aug 2026) is much higher than 2.0 Flash's old pricing — worth knowing if you ever exceed free-tier limits. |
| `PORT` | no | `8787` | |
| `ALLOWED_ORIGINS` | no | `http://localhost:5173` | Comma-separated list of origins allowed to call this API |

## Endpoints

All responses are JSON. Errors look like `{ "error": "CODE", "message": "..." }`.

### `GET /api/health`
`{ "ok": true, "geminiConfigured": true }`

### `POST /api/roadmap/generate`
Generate a brand-new roadmap.

Body: `{ "topic": "Java Full Stack", "difficulty": "beginner", "hoursPerWeek": 10 }`
(`difficulty` and `hoursPerWeek` are optional.)

Response: `{ "phases": [{ "title", "duration", "topics": [{ "title", "resources": [{"title","url"}] }], "projects": ["..."] }] }`

### `POST /api/roadmap/extend`
Add more phases onto an existing roadmap, avoiding repeats.

Body: `{ "topic": "Java Full Stack", "hint": "Spring Boot", "existingPhaseTitles": ["Core Java", "OOP"] }`

Response: same shape as `/generate`.

### `POST /api/tracker/replan`
Assess pace against actual progress; optionally suggest new phases.

Body:
```json
{
  "goalName": "Java Full Stack",
  "targetDate": "2026-12-01",
  "phases": [
    { "title": "Core Java", "totalTopics": 8, "completedTopics": 8, "totalProjects": 2, "completedProjects": 2, "totalTasks": 0, "completedTasks": 0 }
  ]
}
```
(`targetDate` and `difficulty` are optional.)

Response: `{ "paceStatus": "ahead|on_track|behind|stalled", "summary": "...", "recommendations": ["..."], "newPhases": [...] }`
(`newPhases` is usually `[]` — only populated when the AI thinks it's warranted.)

### `POST /api/tracker/daily-plan`
Suggest today's tasks from actual incomplete items.

Body:
```json
{
  "goalName": "Java Full Stack",
  "phases": [
    { "title": "Core Java", "topics": [{"title":"Generics","completed":false}], "projects": [{"title":"Todo CLI","completed":false}] }
  ]
}
```

Response: `{ "message": "...", "suggestedTasks": [{ "title", "phaseTitle", "estMinutes", "reason" }] }`

## Design notes

- **Grounding**: `replan` and `daily-plan` are only ever given the
  learner's actual titles/completion state — the prompts explicitly
  forbid inventing topics that weren't provided, which keeps daily task
  suggestions mapped to real items instead of hallucinated ones.
- **Sanitization**: `src/validate.js` strips/normalizes anything in the
  AI's JSON that doesn't look right (bad URLs, wrong types, oversized
  strings) before it's sent to the client — the routes never trust the
  model's raw output directly.
- **Rate limiting**: a simple in-memory per-IP limiter (30 req/min) in
  `server.js`. Fine for personal/small-scale use; swap for a Redis-backed
  limiter if you deploy this for many concurrent users.

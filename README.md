# StudyTracker — AI Roadmap Generator + Adaptive Tracker

Two parts:

- **`backend/`** — Express server that talks to Google Gemini. Holds the
  API key server-side (never exposed to the browser). Exposes REST
  endpoints for roadmap generation, extending a roadmap, adaptive
  replanning based on progress, and daily task suggestions.
- **`frontend/`** — The React app (Vite). Same UI you had, plus:
  - Difficulty + hours/week inputs when generating a roadmap
  - AI-suggested resource links per topic (shown when you expand a topic's notes)
  - **AI Pace Check**: analyzes your actual progress and tells you if
    you're ahead/on track/behind/stalled, with actionable recommendations,
    and can suggest new phases to append when you're close to finishing
  - **Today's AI Plan**: suggests 2-5 concrete tasks for today pulled from
    your actual incomplete topics/projects, one click to add them as tasks
  - A live connection indicator in the sidebar so you know if the AI
    backend is reachable

## Quick start

**1. Backend**

```bash
cd backend
cp .env.example .env
# edit .env and paste your free Gemini key from https://aistudio.google.com/apikey
npm install
npm start
```

Runs on `http://localhost:8787` by default.

**2. Frontend**

```bash
cd frontend
cp .env.example .env   # only needed if your backend isn't on localhost:8787
npm install
npm run dev
```

Runs on `http://localhost:5173` by default (Vite's default). Open that URL.

## How the AI features work

All AI calls go: **frontend → your backend → Gemini**. The Gemini key
lives only in `backend/.env` and is never sent to or visible in the
browser. See `backend/README.md` for endpoint details.

### Notes on AI-suggested resource links

The model is instructed to only include a resource link when it's
confident it's a real, well-known source (official docs, MDN, etc.),
and to omit resources rather than guess. LLMs can still occasionally
get URLs wrong — treat these as suggestions to verify, not guarantees.

## Deploying

- Backend: any Node host works (Render, Railway, Fly.io, a VPS). Set
  `GEMINI_API_KEY` and `ALLOWED_ORIGINS` (your deployed frontend's origin)
  as environment variables there — don't commit `.env`.
- Frontend: build with `npm run build` in `frontend/`, deploy `dist/`
  anywhere static (Vercel, Netlify, Cloudflare Pages). Set
  `VITE_API_BASE_URL` to your deployed backend's URL at build time.

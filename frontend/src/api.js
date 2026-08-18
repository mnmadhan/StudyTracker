// src/api.js
// Client for the StudyTracker AI backend. No API key here — the backend
// holds the Gemini key server-side and this just calls plain REST endpoints.

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8787").replace(/\/$/, "");

async function post(path, body) {
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
  } catch {
    throw new Error("Can't reach the AI backend. Is it running? (see backend/README)");
  }
  let json;
  try { json = await res.json(); } catch { json = {}; }
  if (!res.ok) {
    throw new Error(json?.message || `Request failed (${res.status})`);
  }
  return json;
}

export async function checkBackendHealth() {
  try {
    const res = await fetch(`${API_BASE}/api/health`);
    if (!res.ok) return { ok: false };
    return await res.json();
  } catch {
    return { ok: false };
  }
}

/** Generate a brand-new roadmap. Returns { phases: [{title,duration,topics:[{title,resources}],projects:[string]}] } */
export function generateRoadmap({ topic, difficulty, hoursPerWeek }) {
  return post("/api/roadmap/generate", { topic, difficulty, hoursPerWeek }).then(r => r.phases);
}

/** Extend an existing roadmap with more phases. */
export function extendRoadmap({ topic, hint, existingPhaseTitles }) {
  return post("/api/roadmap/extend", { topic, hint, existingPhaseTitles }).then(r => r.phases);
}

/** Ask the AI to assess pace and (optionally) suggest new phases. */
export function replanRoadmap({ goalName, difficulty, targetDate, phases }) {
  return post("/api/tracker/replan", { goalName, difficulty, targetDate, phases });
}

/** Ask the AI for today's suggested tasks based on current progress. */
export function getDailyPlan({ goalName, phases }) {
  return post("/api/tracker/daily-plan", { goalName, phases });
}

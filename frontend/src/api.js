// src/api.js
// Client for the StudyTracker backend (auth, cloud sync, AI). The Gemini key
// lives only on the server.

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8787").replace(/\/$/, "");

let authToken = null;
let onUnauthorized = null;
export const setAuthToken = t => { authToken = t; };
export const setUnauthorizedHandler = fn => { onUnauthorized = fn; };

export class ApiError extends Error {
  constructor(message, { status = 0, body = {}, network = false } = {}) {
    super(message);
    this.status = status;
    this.body = body;
    this.network = network;
  }
}

async function request(method, path, body, { auth = true } = {}) {
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(auth && authToken ? { Authorization: `Bearer ${authToken}` } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection (the free server may take ~30s to wake up).", { network: true });
  }
  let json;
  try { json = await res.json(); } catch { json = {}; }
  if (!res.ok) {
    // Only a rejected *session* should sign the user out — not a bad password at the login form.
    if (res.status === 401 && auth && authToken && onUnauthorized) onUnauthorized();
    throw new ApiError(json?.message || `Request failed (${res.status})`, { status: res.status, body: json });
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

/* ---- accounts ---- */
export const register = (email, password) => request("POST", "/api/auth/register", { email, password }, { auth: false });
export const login = (email, password) => request("POST", "/api/auth/login", { email, password }, { auth: false });
export const fetchMe = () => request("GET", "/api/auth/me");
export const deleteAccount = () => request("DELETE", "/api/auth/me");

/* ---- cloud sync ---- */
export const pullData = () => request("GET", "/api/sync");
export const pushData = (data, baseVersion) => request("PUT", "/api/sync", { data, baseVersion });

/* ---- AI ---- */
export function generateRoadmap({ topic, difficulty, hoursPerWeek }) {
  return request("POST", "/api/roadmap/generate", { topic, difficulty, hoursPerWeek }).then(r => r.phases);
}
export function extendRoadmap({ topic, hint, existingPhaseTitles }) {
  return request("POST", "/api/roadmap/extend", { topic, hint, existingPhaseTitles }).then(r => r.phases);
}
export function replanRoadmap({ goalName, difficulty, targetDate, phases, today }) {
  return request("POST", "/api/tracker/replan", { goalName, difficulty, targetDate, phases, today });
}
export function getDailyPlan({ goalName, phases, today }) {
  return request("POST", "/api/tracker/daily-plan", { goalName, phases, today });
}

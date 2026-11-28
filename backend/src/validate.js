// src/validate.js
// Defensive sanitization of AI-returned JSON before it ever reaches the client.
// LLMs occasionally return malformed shapes, missing fields, or fabricated
// URLs — this normalizes/strips anything that doesn't look right rather than
// trusting the model output blindly.

function isRealisticUrl(url) {
  if (typeof url !== "string") return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export function sanitizePhases(rawPhases) {
  if (!Array.isArray(rawPhases)) return [];

  return rawPhases
    .filter(p => p && typeof p === "object")
    .map(p => ({
      title: String(p.title || "Untitled Phase").trim().slice(0, 200),
      duration: String(p.duration || "").trim().slice(0, 60),
      topics: sanitizeTopics(p.topics),
      projects: sanitizeProjects(p.projects),
      starterTasks: sanitizeStarterTasks(p.starterTasks)
    }))
    .filter(p => p.title);
}

function sanitizeStarterTasks(rawTasks) {
  if (!Array.isArray(rawTasks)) return [];
  return rawTasks
    .map(t => {
      if (!t || typeof t !== "object") return null;
      const title = String(t.title || "").trim().slice(0, 200);
      const dayOffsetNum = Number(t.dayOffset);
      const dayOffset = Number.isFinite(dayOffsetNum) ? Math.max(1, Math.min(60, Math.round(dayOffsetNum))) : 1;
      return title ? { title, dayOffset } : null;
    })
    .filter(Boolean)
    .slice(0, 4);
}

function sanitizeTopics(rawTopics) {
  if (!Array.isArray(rawTopics)) return [];
  return rawTopics
    .map(t => {
      // Accept either a plain string or {title, resources}
      if (typeof t === "string") return { title: t.trim().slice(0, 200), resources: [] };
      if (t && typeof t === "object") {
        const title = String(t.title || "").trim().slice(0, 200);
        const resources = Array.isArray(t.resources)
          ? t.resources
              .filter(r => r && typeof r === "object" && isRealisticUrl(r.url))
              .map(r => ({
                title: String(r.title || r.url).trim().slice(0, 120),
                url: r.url.trim()
              }))
              .slice(0, 2)
          : [];
        return { title, resources };
      }
      return null;
    })
    .filter(t => t?.title);
}

function projectTitle(p) {
  if (typeof p === "string") return p.trim().slice(0, 200);
  return p?.title ? String(p.title).trim().slice(0, 200) : "";
}

function sanitizeProjects(rawProjects) {
  if (!Array.isArray(rawProjects)) return [];
  return rawProjects
    .map(projectTitle)
    .filter(Boolean)
    .slice(0, 3);
}

export function sanitizeReplan(raw) {
  const validStatuses = ["ahead", "on_track", "behind", "stalled"];
  const paceStatus = validStatuses.includes(raw?.paceStatus) ? raw.paceStatus : "on_track";
  const summary = String(raw?.summary || "").trim().slice(0, 600);
  const recommendations = Array.isArray(raw?.recommendations)
    ? raw.recommendations.map(r => String(r).trim().slice(0, 200)).filter(Boolean).slice(0, 5)
    : [];
  const newPhases = sanitizePhases(raw?.newPhases);
  return { paceStatus, summary, recommendations, newPhases };
}

export function sanitizeDailyPlan(raw) {
  const message = String(raw?.message || "").trim().slice(0, 200);
  const suggestedTasks = Array.isArray(raw?.suggestedTasks)
    ? raw.suggestedTasks
        .map(t => ({
          title: String(t?.title || "").trim().slice(0, 200),
          phaseTitle: String(t?.phaseTitle || "").trim().slice(0, 200),
          estMinutes: Number.isFinite(Number(t?.estMinutes)) ? Math.max(15, Math.min(90, Math.round(Number(t.estMinutes)))) : 30,
          reason: String(t?.reason || "").trim().slice(0, 200)
        }))
        .filter(t => t.title)
        .slice(0, 5)
    : [];
  return { message, suggestedTasks };
}

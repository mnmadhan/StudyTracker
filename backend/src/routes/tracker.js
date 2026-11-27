// src/routes/tracker.js
import { Router } from "express";
import { callGeminiJSON } from "../gemini.js";
import { buildReplanPrompt, buildDailyPlanPrompt } from "../prompts.js";
import { sanitizeReplan, sanitizeDailyPlan } from "../validate.js";

const router = Router();
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const cleanDate = d => (typeof d === "string" && DATE_RE.test(d) ? d : undefined);
const objs = arr => arr.filter(x => x && typeof x === "object");

// POST /api/tracker/replan
// body: { goalName, difficulty?, targetDate?, phases: [{ title, totalTopics, completedTopics, totalProjects, completedProjects, totalTasks, completedTasks }] }
router.post("/replan", async (req, res, next) => {
  try {
    const { goalName, difficulty, targetDate, phases, today } = req.body || {};
    if (!goalName || typeof goalName !== "string") {
      return res.status(400).json({ error: "BAD_REQUEST", message: "A 'goalName' is required." });
    }
    if (!Array.isArray(phases) || phases.length === 0) {
      return res.status(400).json({ error: "BAD_REQUEST", message: "At least one phase with progress data is required." });
    }
    const cleanPhases = objs(phases.slice(0, 30)).map(p => ({
      title: String(p.title || "").slice(0, 200),
      totalTopics: Number(p.totalTopics) || 0,
      completedTopics: Number(p.completedTopics) || 0,
      totalProjects: Number(p.totalProjects) || 0,
      completedProjects: Number(p.completedProjects) || 0,
      totalTasks: Number(p.totalTasks) || 0,
      completedTasks: Number(p.completedTasks) || 0
    }));

    if (!cleanPhases.length) {
      return res.status(400).json({ error: "BAD_REQUEST", message: "At least one valid phase is required." });
    }
    const { system, user } = buildReplanPrompt({
      goalName: goalName.trim().slice(0, 200),
      difficulty: typeof difficulty === "string" ? difficulty.slice(0, 40) : undefined,
      targetDate: cleanDate(targetDate),
      today: cleanDate(today),
      phases: cleanPhases
    });
    const raw = await callGeminiJSON({ system, user, temperature: 0.5 });
    res.json(sanitizeReplan(raw));
  } catch (err) {
    next(err);
  }
});

// POST /api/tracker/daily-plan
// body: { goalName, phases: [{ title, topics: [{title,completed}], projects: [{title,completed}] }] }
router.post("/daily-plan", async (req, res, next) => {
  try {
    const { goalName, phases, today } = req.body || {};
    if (!goalName || typeof goalName !== "string") {
      return res.status(400).json({ error: "BAD_REQUEST", message: "A 'goalName' is required." });
    }
    if (!Array.isArray(phases) || phases.length === 0) {
      return res.status(400).json({ error: "BAD_REQUEST", message: "At least one phase is required." });
    }
    const cleanPhases = objs(phases.slice(0, 30)).map(p => ({
      title: String(p.title || "").slice(0, 200),
      topics: Array.isArray(p.topics) ? objs(p.topics.slice(0, 50)).map(t => ({ title: String(t.title || "").slice(0, 200), completed: !!t.completed })) : [],
      projects: Array.isArray(p.projects) ? objs(p.projects.slice(0, 20)).map(pr => ({ title: String(pr.title || "").slice(0, 200), completed: !!pr.completed })) : []
    }));

    if (!cleanPhases.length) {
      return res.status(400).json({ error: "BAD_REQUEST", message: "At least one valid phase is required." });
    }
    const allDone = cleanPhases.every(p => p.topics.every(t => t.completed) && p.projects.every(pr => pr.completed));
    if (allDone) {
      return res.json({ message: "Everything in this roadmap is already complete — nice work!", suggestedTasks: [] });
    }

    const { system, user } = buildDailyPlanPrompt({ goalName: goalName.trim().slice(0, 200), phases: cleanPhases, today: cleanDate(today) });
    const raw = await callGeminiJSON({ system, user, temperature: 0.5 });
    res.json(sanitizeDailyPlan(raw));
  } catch (err) {
    next(err);
  }
});

export default router;

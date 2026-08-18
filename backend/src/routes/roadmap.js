// src/routes/roadmap.js
import { Router } from "express";
import { callGeminiJSON } from "../gemini.js";
import { buildGenerateRoadmapPrompt, buildExtendRoadmapPrompt } from "../prompts.js";
import { sanitizePhases } from "../validate.js";

const router = Router();

// POST /api/roadmap/generate
// body: { topic: string, difficulty?: "beginner"|"intermediate"|"advanced", hoursPerWeek?: number }
router.post("/generate", async (req, res, next) => {
  try {
    const { topic, difficulty, hoursPerWeek } = req.body || {};
    if (!topic || typeof topic !== "string" || !topic.trim()) {
      return res.status(400).json({ error: "BAD_REQUEST", message: "A non-empty 'topic' is required." });
    }
    const { system, user } = buildGenerateRoadmapPrompt({
      topic: topic.trim().slice(0, 200),
      difficulty: ["beginner", "intermediate", "advanced"].includes(difficulty) ? difficulty : "beginner",
      hoursPerWeek: Number.isFinite(Number(hoursPerWeek)) ? Math.max(1, Math.min(80, Number(hoursPerWeek))) : undefined
    });
    const raw = await callGeminiJSON({ system, user, temperature: 0.7 });
    const phases = sanitizePhases(raw?.phases);
    if (!phases.length) {
      return res.status(502).json({ error: "EMPTY", message: "The model didn't return any usable phases. Try again." });
    }
    res.json({ phases });
  } catch (err) {
    next(err);
  }
});

// POST /api/roadmap/extend
// body: { topic: string, hint?: string, existingPhaseTitles?: string[] }
router.post("/extend", async (req, res, next) => {
  try {
    const { topic, hint, existingPhaseTitles } = req.body || {};
    if (!topic || typeof topic !== "string" || !topic.trim()) {
      return res.status(400).json({ error: "BAD_REQUEST", message: "A non-empty 'topic' is required." });
    }
    const { system, user } = buildExtendRoadmapPrompt({
      topic: topic.trim().slice(0, 200),
      hint: typeof hint === "string" ? hint.trim().slice(0, 200) : "",
      existingPhaseTitles: Array.isArray(existingPhaseTitles) ? existingPhaseTitles.map(String).slice(0, 30) : []
    });
    const raw = await callGeminiJSON({ system, user, temperature: 0.7 });
    const phases = sanitizePhases(raw?.phases);
    if (!phases.length) {
      return res.status(502).json({ error: "EMPTY", message: "The model didn't return any usable phases. Try again." });
    }
    res.json({ phases });
  } catch (err) {
    next(err);
  }
});

export default router;

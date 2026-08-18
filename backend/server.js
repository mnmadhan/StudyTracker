// server.js
import "dotenv/config";
import express from "express";
import cors from "cors";
import roadmapRoutes from "./src/routes/roadmap.js";
import trackerRoutes from "./src/routes/tracker.js";
import { AIError } from "./src/gemini.js";

const app = express();
const PORT = process.env.PORT || 8787;
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "http://localhost:5173")
  .split(",")
  .map(o => o.trim())
  .filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    // Allow no-origin requests (curl, server-to-server) and any configured origin.
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    callback(new Error("Not allowed by CORS"));
  }
}));
app.use(express.json({ limit: "1mb" }));

// Basic per-process rate limiting (simple in-memory token bucket per IP)
const buckets = new Map();
const WINDOW_MS = 60_000;
const MAX_REQ_PER_WINDOW = 30;
app.use("/api", (req, res, next) => {
  const key = req.ip || "unknown";
  const now = Date.now();
  const bucket = buckets.get(key) || { count: 0, resetAt: now + WINDOW_MS };
  if (now > bucket.resetAt) {
    bucket.count = 0;
    bucket.resetAt = now + WINDOW_MS;
  }
  bucket.count += 1;
  buckets.set(key, bucket);
  if (bucket.count > MAX_REQ_PER_WINDOW) {
    return res.status(429).json({ error: "RATE_LIMIT", message: "Too many requests — please slow down." });
  }
  next();
});

app.get("/api/health", (req, res) => {
  res.json({ ok: true, geminiConfigured: !!process.env.GEMINI_API_KEY });
});

app.use("/api/roadmap", roadmapRoutes);
app.use("/api/tracker", trackerRoutes);

app.use((req, res) => {
  res.status(404).json({ error: "NOT_FOUND", message: "No such endpoint." });
});

// Centralized error handler
app.use((err, req, res, next) => {
  if (err instanceof AIError) {
    return res.status(err.status).json({ error: err.code, message: err.message });
  }
  if (err.message === "Not allowed by CORS") {
    return res.status(403).json({ error: "CORS", message: "Origin not allowed." });
  }
  console.error(err);
  res.status(500).json({ error: "INTERNAL", message: "Something went wrong on the server." });
});

app.listen(PORT, () => {
  console.log(`StudyTracker AI backend listening on http://localhost:${PORT}`);
  if (!process.env.GEMINI_API_KEY) {
    console.warn("⚠️  GEMINI_API_KEY is not set — AI endpoints will return errors until you add one to .env");
  }
});

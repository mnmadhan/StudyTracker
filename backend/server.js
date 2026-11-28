// server.js
import "dotenv/config";
import express from "express";
import cors from "cors";
import authRoutes from "./src/routes/auth.js";
import syncRoutes from "./src/routes/sync.js";
import roadmapRoutes from "./src/routes/roadmap.js";
import trackerRoutes from "./src/routes/tracker.js";
import { AIError } from "./src/gemini.js";
import { requireAuth, assertAuthConfig } from "./src/auth.js";
import { rateLimit } from "./src/limits.js";
import { initDb } from "./src/db.js";
import { pathToFileURL } from "node:url";

export function createApp() {
  const app = express();

  // Behind Render/Railway/Fly there is one proxy hop; without this every user
  // appears to come from the proxy's IP and shares a single rate-limit bucket.
  app.set("trust proxy", Number(process.env.TRUST_PROXY ?? 1));

  // The Capacitor Android/iOS app calls from these origins, so they are always
  // allowed in addition to whatever you list in ALLOWED_ORIGINS.
  const appOrigins = ["https://localhost", "http://localhost", "capacitor://localhost"];
  const allowedOrigins = new Set([
    ...(process.env.ALLOWED_ORIGINS || "http://localhost:5173").split(",").map(o => o.trim()).filter(Boolean),
    ...appOrigins
  ]);

  app.use(cors({
    origin(origin, callback) {
      // No Origin header = curl / server-to-server. Auth (JWT) is what protects the API.
      if (!origin || allowedOrigins.has(origin)) return callback(null, true);
      callback(new Error("Not allowed by CORS"));
    }
  }));
  app.use(express.json({ limit: "2mb" }));

  app.use("/api", rateLimit({ windowMs: 60_000, max: 120 }));

  app.get("/api/health", (req, res) => {
    res.json({ ok: true, geminiConfigured: !!process.env.GEMINI_API_KEY });
  });

  // Login/register: strict, to slow down password guessing.
  app.use("/api/auth/login", rateLimit({ windowMs: 15 * 60_000, max: Number(process.env.LOGIN_LIMIT || 20), message: "Too many sign-in attempts. Try again in a few minutes." }));
  app.use("/api/auth/register", rateLimit({ windowMs: 60 * 60_000, max: Number(process.env.REGISTER_LIMIT || 10), message: "Too many sign-ups from this network. Try again later." }));
  app.use("/api/auth", authRoutes);

  app.use("/api/sync", syncRoutes);

  // AI endpoints: signed-in users only, with a per-user burst + daily cap so a
  // single account can't drain your Gemini quota.
  const aiPerMinute = rateLimit({ windowMs: 60_000, max: 10, keyFn: r => r.user?.id || r.ip, message: "Slow down — too many AI requests this minute." });
  const aiPerDay = rateLimit({ windowMs: 24 * 60 * 60_000, max: Number(process.env.AI_DAILY_LIMIT || 60), keyFn: r => r.user?.id || r.ip, message: "Daily AI limit reached. Try again tomorrow." });
  app.use("/api/roadmap", requireAuth, aiPerMinute, aiPerDay, roadmapRoutes);
  app.use("/api/tracker", requireAuth, aiPerMinute, aiPerDay, trackerRoutes);

  app.use((req, res) => {
    res.status(404).json({ error: "NOT_FOUND", message: "No such endpoint." });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof AIError) {
      return res.status(err.status).json({ error: err.code, message: err.message });
    }
    if (err.message === "Not allowed by CORS") {
      return res.status(403).json({ error: "CORS", message: "Origin not allowed." });
    }
    if (err.type === "entity.too.large") {
      return res.status(413).json({ error: "TOO_LARGE", message: "Request body too large." });
    }
    if (err.type === "entity.parse.failed") {
      return res.status(400).json({ error: "BAD_REQUEST", message: "Invalid JSON." });
    }
    console.error(err);
    res.status(500).json({ error: "INTERNAL", message: "Something went wrong on the server." });
  });

  return app;
}

// Only start listening when run directly (tests import createApp instead).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assertAuthConfig();
  await initDb();
  const PORT = process.env.PORT || 8787;
  createApp().listen(PORT, () => {
    console.log(`StudyTracker backend listening on :${PORT}`);
    if (!process.env.GEMINI_API_KEY) {
      console.warn("⚠️  GEMINI_API_KEY is not set — AI endpoints will return errors until you add one.");
    }
  });
}
